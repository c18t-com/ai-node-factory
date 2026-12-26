package run

import (
	"crypto/rand"
	"fmt"
	"slices"
	"strings"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
)

// handing starts the id of the mail that asks the session to give work to a separate agent.
const handing = "agent-"

// Post keeps a message until Claude proves that it has it. agent is empty for the session itself.
func Post(r *factoryv1.Run, agent, text, entry string) *factoryv1.Mail {
	m := &factoryv1.Mail{Id: rand.Text()[:8], Agent: agent, Text: text, Entry: entry}
	r.Mail = append(r.GetMail(), m)
	return m
}

func dropMail(r *factoryv1.Run, id string) {
	r.Mail = slices.DeleteFunc(r.GetMail(), func(m *factoryv1.Mail) bool { return m.GetId() == id })
}

// Received forgets what Claude proves to have, by naming it.
func Received(r *factoryv1.Run, ids []string) {
	for _, m := range r.GetMail() {
		if slices.Contains(ids, m.GetId()) {
			markReceived(r, m.GetEntry())
		}
	}
	r.Mail = slices.DeleteFunc(r.GetMail(), func(m *factoryv1.Mail) bool { return slices.Contains(ids, m.GetId()) })
}

func markReceived(r *factoryv1.Run, entry string) {
	for _, v := range r.GetVisits() {
		for _, e := range v.GetEntries() {
			if entry != "" && e.GetId() == entry {
				e.Received = true
			}
		}
	}
}

// Collect gives the mail for the session or for an agent, which stays until it is proved to be received.
func Collect(r *factoryv1.Run, agent string) (texts, ids []string) {
	for _, m := range r.GetMail() {
		if m.GetAgent() == agent && r.GetPause() == factoryv1.Pause_PAUSE_UNSPECIFIED {
			m.Given = true
			markReceived(r, m.GetEntry())
			texts, ids = append(texts, m.GetText()), append(ids, m.GetId())
		}
	}
	return texts, ids
}

// separate tells whether a step has its own model, effort or memory, which only a separate agent can have.
func separate(s *factoryv1.Step) bool {
	c := s.GetClaude()
	return c.GetModel() != factoryv1.Model_MODEL_UNSPECIFIED || c.GetEffort() != factoryv1.Effort_EFFORT_UNSPECIFIED ||
		c.GetFreshMemory()
}

func handOver(r *factoryv1.Run, s *factoryv1.Step) {
	if !separate(s) {
		return
	}
	r.Mail = slices.DeleteFunc(r.GetMail(), func(m *factoryv1.Mail) bool {
		return strings.HasPrefix(m.GetId(), handing+"step-")
	})
	key := "step-" + Current(r).GetId()
	var with []string
	if m := s.GetClaude().GetModel(); m != factoryv1.Model_MODEL_UNSPECIFIED {
		with = append(with, "the model "+strings.ToLower(strings.TrimPrefix(m.String(), "MODEL_")))
	}
	if e := s.GetClaude().GetEffort(); e != factoryv1.Effort_EFFORT_UNSPECIFIED {
		with = append(with, "the effort "+strings.ToLower(strings.TrimPrefix(e.String(), "EFFORT_"))+
			", which the developer asks for")
	}
	settings := ""
	if len(with) > 0 {
		settings = " with " + strings.Join(with, " and ")
	}
	Post(r, "", fmt.Sprintf("The next step is for a separate agent. Start one with the Agent tool%s, without a fork, and "+
		"give it exactly this prompt: %q. Then call listen, without doing anything of the step yourself.",
		settings, AgentPrompt(key)), "").Id = handing + key
}

// AgentPrompt is what a separate agent is started with, to know what to do.
func AgentPrompt(key string) string {
	return "Call the tool current_step of the plugin ai-node-factory with key: " + key + ". Do what it says, and nothing else."
}

func followText(r *factoryv1.Run) string {
	return fmt.Sprintf(
		"Another workflow runs on its own, beside this one. Start a separate agent with the Agent tool, in "+
			"the background, and give it exactly this prompt: %q. Then go on with your own work.",
		AgentPrompt("run-"+r.GetId()),
	)
}

// Bind gives a run, or its current step, to the separate agent that knows its key.
func Bind(r *factoryv1.Run, key, agent string) bool {
	switch {
	case agent == "" || key == "":
		return false
	case key == "run-"+r.GetId():
		r.Follower = agent
	case Current(r) != nil && key == "step-"+Current(r).GetId():
		r.Worker = agent
	default:
		return false
	}
	dropMail(r, handing+key)
	return true
}

// Doing tells whether the session, or this agent, is the one that has to act now.
func Doing(r *factoryv1.Run, agent string) bool {
	if Needs(r) != Claude {
		return false
	}
	if r.GetRevision() == nil && separate(current(r)) {
		return agent != "" && agent == r.GetWorker()
	}
	return agent == doer(r)
}

// Give is what Claude has to do now.
func Give(r *factoryv1.Run) string {
	Current(r).Given = true
	if r.GetRevision() != nil {
		return revisionText(r.GetRevision())
	}
	return stepText(r)
}

func revisionText(revision *factoryv1.Revision) string {
	return fmt.Sprintf("The developer read the file %s and asks for a change: %s\n\nChange this file only. Then call "+
		"finish_step with step: %s and say what you changed as the result.",
		revision.GetPath(), revision.GetText(), revision.GetId())
}

func stepText(r *factoryv1.Run) string {
	s := current(r)
	var b strings.Builder
	part := func(title, text string) {
		if strings.TrimSpace(text) != "" {
			fmt.Fprintf(&b, "\n\n## %s\n\n%s", title, text)
		}
	}
	fmt.Fprintf(&b, "# Current step: %s", s.GetName())
	i := s.GetIntersection()
	looksAt := func(source factoryv1.Source) bool {
		return i == nil || len(i.GetLooksAt()) == 0 || slices.Contains(i.GetLooksAt(), source)
	}
	if looksAt(factoryv1.Source_SOURCE_REQUEST) {
		part("Request of the developer", r.GetRequest())
	}
	if c := s.GetClaude(); c != nil && separate(s) && !c.GetFreshMemory() {
		part("Results of the steps already done", allResults(r))
	} else if looksAt(factoryv1.Source_SOURCE_PREVIOUS_RESULT) {
		part("Result of the previous step", LastResult(r))
	}
	switch kind := s.GetKind().(type) {
	case *factoryv1.Step_Claude:
		claudeText(kind.Claude, s.GetId(), part)
	case *factoryv1.Step_Intersection:
		intersectionText(i, s.GetId(), part)
	case *factoryv1.Step_End:
		part(
			"What to do",
			fmt.Sprintf("Write the final report for the developer. It contains: %s\n\nThen call finish_step "+
				"with step: %s and the report as the result.", kind.End.GetReport(), s.GetId()),
		)
	}
	return b.String()
}

func allResults(r *factoryv1.Run) string {
	var all []string
	for _, v := range r.GetVisits() {
		if v.GetResult() != "" {
			all = append(all, fmt.Sprintf("### %s\n\n%s", Step(r, v.GetStep()).GetName(), v.GetResult()))
		}
	}
	return strings.Join(all, "\n\n")
}

func list(items []string) string {
	var b strings.Builder
	for _, item := range items {
		if strings.TrimSpace(item) != "" {
			fmt.Fprintf(&b, "- %s\n", item)
		}
	}
	return strings.TrimSuffix(b.String(), "\n")
}

func claudeText(c *factoryv1.ClaudeStep, id string, part func(title, text string)) {
	part("Instructions", c.GetInstructions())
	part("Skills to use for this step", list(c.GetSkills()))
	if c.GetDocument() != "" {
		part("File to write for the developer", c.GetDocument())
	}
	part("Conditions to meet before finishing", list(c.GetConditions()))
	rules := []string{"Do only this step."}
	switch c.GetFiles() {
	case factoryv1.FileRule_FILE_RULE_SOME:
		rules = append(rules, "Files you may change: "+strings.Join(c.GetPaths(), ", "))
	case factoryv1.FileRule_FILE_RULE_NONE:
		rules = append(rules, "You may not change any file.")
	default:
	}
	switch {
	case c.GetCommands() == factoryv1.CommandRule_COMMAND_RULE_REFUSE:
		rules = append(rules, "You may not run any command.")
	case c.GetCommands() == factoryv1.CommandRule_COMMAND_RULE_RUN && c.GetFiles() == factoryv1.FileRule_FILE_RULE_UNSPECIFIED:
	default:
		text := "Before running a command, call ask_to_run."
		if len(c.GetAllowedCommands()) > 0 {
			text += " These ones run without asking, exactly as written: " + strings.Join(c.GetAllowedCommands(), ", ")
		}
		rules = append(rules, text)
	}
	if c.GetNoQuestions() {
		rules = append(rules, "Do not ask any question: decide by yourself, and say what you assumed in the result.")
	} else {
		rules = append(rules, "To ask the developer something, call ask.")
	}
	rules = append(
		rules,
		"To show the developer a file of the project, such as a plan, a web page or an image, call show_file. "+
			"Do so when they ask for a document.",
	)
	part("Rules", list(rules))
	finish := "Call finish_step with step: " + id + " and, as the result, what the next step needs to know."
	if len(c.GetConditions()) > 0 {
		finish += " Say how each condition is met."
	}
	part("When it is done", finish)
}

func intersectionText(i *factoryv1.Intersection, id string, part func(title, text string)) {
	var paths []string
	for _, p := range i.GetPaths() {
		paths = append(paths, fmt.Sprintf("%s (%s): %s", p.GetId(), p.GetName(), p.GetCondition()))
	}
	part("Choose one of these paths", list(paths))
	part("Advice", i.GetAdvice())
	var from []string
	for _, source := range i.GetLooksAt() {
		from = append(from, map[factoryv1.Source]string{
			factoryv1.Source_SOURCE_REQUEST:         "the request",
			factoryv1.Source_SOURCE_PREVIOUS_RESULT: "the result of the previous step",
			factoryv1.Source_SOURCE_FILES:           "the files of the project",
		}[source])
	}
	if len(from) > 0 {
		part("What to look at", "Judge from "+strings.Join(from, " and ")+" alone.")
	}
	how := "Call choose_path with step: " + id + ", the path and your reason. Set sure to false when you hesitate"
	if i.GetStrict() {
		how += ". Give each clue that leads to this path: with only one, you are not sure"
	}
	if i.GetFallback() != "" {
		how += ". Set nothing_fits when no condition fits"
	}
	part("How to answer", how+".")
}
