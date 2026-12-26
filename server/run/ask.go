package run

import (
	"crypto/rand"
	"fmt"
	"slices"
	"strings"
	"time"

	"google.golang.org/protobuf/types/known/timestamppb"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
)

func ask(r *factoryv1.Run, now time.Time, a *factoryv1.Ask) *factoryv1.Ask {
	a.Id, a.At = rand.Text(), timestamppb.New(now)
	r.Asks = append(r.GetAsks(), a)
	return a
}

// AskQuestion puts a question of Claude to the developer. agent is empty for the session itself.
func AskQuestion(r *factoryv1.Run, agent, text string, answers []string, now time.Time) (*factoryv1.Ask, error) {
	// While a request waits, the question of another agent comes after it.
	if need := Needs(r); need != Claude && need != Developer {
		return nil, Refusal("No step is in progress, so there is nothing to ask in the page.")
	}
	if current(r).GetClaude().GetNoQuestions() || r.GetRevision() != nil {
		return nil, Refusal("No question is allowed at this step, and the developer did not see it. " +
			"Decide by yourself, and say what you assumed in the result of the step.")
	}
	if strings.TrimSpace(text) == "" {
		return nil, Refusal("The question is empty.")
	}
	return ask(r, now, &factoryv1.Ask{Agent: agent, Kind: &factoryv1.Ask_Question{
		Question: &factoryv1.Question{Text: text, Answers: answers},
	}}), nil
}

// AskCommand puts a command to the developer, unless it may already run.
func AskCommand(r *factoryv1.Run, agent, command, why string, now time.Time) (*factoryv1.Ask, error) {
	switch rule, reason := commandRule(r, agent, command); rule {
	case allowed:
		return nil, Refusal("This command may already run: run it.")
	case refused:
		return nil, Refusal(reason)
	}
	if strings.TrimSpace(why) == "" {
		return nil, Refusal("Say why you need this command.")
	}
	return ask(r, now, &factoryv1.Ask{Agent: agent, Kind: &factoryv1.Ask_Command{
		Command: &factoryv1.CommandRequest{Command: command, Why: why},
	}}), nil
}

func askApproval(r *factoryv1.Run, a *factoryv1.Approval, now time.Time) {
	request := &factoryv1.ApprovalRequest{
		Message: a.GetMessage(), NeedsReason: a.GetNeedsReason(), Shows: a.GetShows(),
	}
	for _, point := range a.GetChecklist() {
		if strings.TrimSpace(point) != "" {
			request.Checklist = append(request.GetChecklist(), point)
		}
	}
	if slices.Contains(a.GetShows(), factoryv1.Shown_SHOWN_SUMMARY) {
		request.Summary = LastResult(r)
	}
	if slices.Contains(a.GetShows(), factoryv1.Shown_SHOWN_FILES) {
		request.Files = changedFiles(r)
	}
	if slices.Contains(a.GetShows(), factoryv1.Shown_SHOWN_PREVIEW) {
		request.Preview = linkIn(LastResult(r))
	}
	ask(r, now, &factoryv1.Ask{Kind: &factoryv1.Ask_Approval{Approval: request}})
}

func changedFiles(r *factoryv1.Run) []string {
	var files []string
	for _, v := range r.GetVisits() {
		for _, a := range v.GetActions() {
			if a.GetKind() == factoryv1.Action_KIND_EDIT && !slices.Contains(files, a.GetTarget()) {
				files = append(files, a.GetTarget())
			}
		}
	}
	return files
}

func linkIn(text string) string {
	for word := range strings.FieldsSeq(text) {
		word = strings.Trim(word, "<>()[]\"'`.,*")
		if strings.HasPrefix(word, "http://") || strings.HasPrefix(word, "https://") {
			return word
		}
	}
	return ""
}

// ErrReason refuses to ask for changes without saying which.
const ErrReason Refusal = "Say what has to change."

// Answer gives the answer of the developer to the request that is shown.
func Answer(r *factoryv1.Run, a *factoryv1.Answer, now time.Time) error {
	if len(r.GetAsks()) == 0 || r.GetAsks()[0].GetId() != a.GetAsk() {
		return ErrAnswered
	}
	request := r.GetAsks()[0]
	text := strings.TrimSpace(a.GetText())
	said, then, err := settle(r, request, a, text, now)
	if err != nil {
		return err
	}
	if c := request.GetCommand(); c != nil {
		say(r, factoryv1.From_FROM_CLAUDE, c.GetWhy(), now).Command = &factoryv1.AnsweredCommand{
			Command: c.GetCommand(), Choice: a.GetChoice(),
		}
	} else if q := title(request); q != "" {
		say(r, factoryv1.From_FROM_CLAUDE, q, now)
	}
	if said != "" {
		say(r, factoryv1.From_FROM_DEVELOPER, said, now)
	}
	r.Asks, r.Stops = r.GetAsks()[1:], 0
	then()
	return nil
}

// title keeps the request in the conversation: the answer alone makes no sense.
func title(a *factoryv1.Ask) string {
	switch kind := a.GetKind().(type) {
	case *factoryv1.Ask_Question:
		return kind.Question.GetText()
	case *factoryv1.Ask_Hesitation:
		return kind.Hesitation.GetWhy()
	case *factoryv1.Ask_Approval:
		return kind.Approval.GetMessage()
	default:
		return ""
	}
}

// settle checks an answer, then gives what the developer said, if anything, and what it changes.
func settle(
	r *factoryv1.Run, request *factoryv1.Ask, a *factoryv1.Answer, text string, now time.Time,
) (said string, then func(), err error) {
	empty := func() (string, func(), error) { return "", nil, Refusal("The answer is empty.") }
	step := Current(r).GetStep()
	reply := func(words string) func() {
		return func() { Post(r, request.GetAgent(), words, "") }
	}
	switch kind := request.GetKind().(type) {
	case *factoryv1.Ask_Question:
		if text == "" {
			return empty()
		}
		// Exactly what was written, not the trimmed text.
		return a.GetText(), reply("The developer answers: " + a.GetText()), nil

	case *factoryv1.Ask_Command:
		command := kind.Command.GetCommand()
		switch a.GetChoice() {
		case factoryv1.Choice_CHOICE_ALLOW, factoryv1.Choice_CHOICE_ALWAYS_ALLOW:
			once := a.GetChoice() == factoryv1.Choice_CHOICE_ALLOW
			return "", func() {
				r.Grants = append(r.GetGrants(), &factoryv1.Grant{Step: step, Command: command, Once: once})
				reply("The developer accepts. Run exactly this command now: " + command)()
			}, nil
		case factoryv1.Choice_CHOICE_REFUSE:
			return "", reply("The developer refuses this command. Do not run it, and go on without it."), nil
		default:
			if text == "" {
				return empty()
			}
			return text, reply("The developer does not want this command, and says what to do instead: " + text), nil
		}

	case *factoryv1.Ask_Hesitation:
		i := current(r).GetIntersection()
		if a.GetChoice() == factoryv1.Choice_CHOICE_PATH {
			path := pathNamed(i, a.GetPath())
			if path == nil {
				return "", nil, Refusal("This path does not exist.")
			}
			return path.GetName(), func() { leave(r, path.GetId(), "", now) }, nil
		}
		if text == "" {
			return empty()
		}
		return text, reply("The developer explains, and wants you to choose again: " + text), nil

	case *factoryv1.Ask_Approval:
		if a.GetChoice() == factoryv1.Choice_CHOICE_APPROVE {
			if int(a.GetTicked()) < len(kind.Approval.GetChecklist()) {
				return "", nil, Refusal("Tick every point before approving.")
			}
			return "Approved", func() { leave(r, "approved", "", now) }, nil
		}
		if text == "" && kind.Approval.GetNeedsReason() {
			return "", nil, ErrReason
		}
		said = text
		if text == "" {
			said = "Changes requested"
		}
		return said, func() {
			leave(r, "changes", "The developer did not approve and asks for changes: "+said, now)
		}, nil

	case *factoryv1.Ask_Stuck:
		return settleStuck(r, a, text, now)

	default:
		if a.GetChoice() == factoryv1.Choice_CHOICE_END {
			return "End the run", func() { End(r, now) }, nil
		}
		return "Go on", func() {
			r.Reached[step] = 0
			begin(r, current(r), now)
		}, nil
	}
}

func settleStuck(r *factoryv1.Run, a *factoryv1.Answer, text string, now time.Time) (string, func(), error) {
	step := Current(r).GetStep()
	other := current(r).GetRunWorkflow() != nil
	switch a.GetChoice() {
	case factoryv1.Choice_CHOICE_END:
		return "End the run", func() { End(r, now) }, nil
	case factoryv1.Choice_CHOICE_GO_ON:
		return "Go on anyway", func() {
			delete(r.GetFailures(), step)
			say(r, factoryv1.From_FROM_SYSTEM, "Going on although it failed", now)
			if other {
				leave(r, "out", "", now)
				return
			}
			leave(r, "pass", "", now)
		}, nil
	default:
		if other {
			// Asked again: the step starts its workflow anew.
			return "Try again", func() { Current(r).Child = "" }, nil
		}
		if text == "" {
			return "", nil, Refusal("Write what Claude should try.")
		}
		return text, func() {
			delete(r.GetFailures(), step)
			leave(r, "fail", Current(r).GetResult()+"\n\nThe developer advises: "+text, now)
		}, nil
	}
}

// Tell sends a message that Claude did not ask for. While a request waits, it is the answer to it.
func Tell(r *factoryv1.Run, text string, now time.Time) error {
	if Ended(r) || Current(r) == nil {
		return Refusal("This run does not listen any more.")
	}
	if len(r.GetAsks()) > 0 {
		return Answer(r, &factoryv1.Answer{Ask: r.GetAsks()[0].GetId(), Text: text}, now)
	}
	if strings.TrimSpace(text) == "" {
		return Refusal("The message is empty.")
	}
	e := say(r, factoryv1.From_FROM_DEVELOPER, text, now)
	Post(r, doer(r), "The developer writes, without leaving the step: "+text, e.GetId())
	return nil
}

// doer is the separate agent on the current step, or nobody for the session itself.
func doer(r *factoryv1.Run) string {
	if r.GetWorker() != "" {
		return r.GetWorker()
	}
	return r.GetFollower()
}

// Reconsider comes back to the last intersection, for the developer to take another path.
func Reconsider(r *factoryv1.Run, visit string, now time.Time) error {
	if Ended(r) {
		return Refusal("This run has ended.")
	}
	for _, v := range r.GetVisits() {
		i := Step(r, v.GetStep()).GetIntersection()
		if v.GetId() != visit || i == nil || v.GetEndedAt() == nil {
			continue
		}
		Current(r).EndedAt = timestamppb.New(now)
		r.Asks, r.Mail, r.Revision, r.Worker = nil, nil, nil, ""
		r.Pause = factoryv1.Pause_PAUSE_UNSPECIFIED
		r.Visits = append(r.GetVisits(), &factoryv1.Visit{
			Id: rand.Text(), Step: v.GetStep(), StartedAt: timestamppb.New(now),
		})
		ask(r, now, &factoryv1.Ask{Kind: &factoryv1.Ask_Hesitation{Hesitation: &factoryv1.Hesitation{
			Why: "Which path should the run take from here?", Paths: i.GetPaths(), Again: true,
		}}})
		return nil
	}
	return Refusal("There is no choice to change here.")
}

// Revise asks for a change to a file that Claude wrote.
func Revise(r *factoryv1.Run, path, text string, now time.Time) error {
	i := slices.IndexFunc(r.GetDocuments(), func(d *factoryv1.Document) bool { return d.GetPath() == path })
	switch {
	case Ended(r):
		return Refusal("This run has ended.")
	case i < 0:
		return Refusal("This file was not written during this run.")
	case strings.TrimSpace(text) == "":
		return Refusal("Say what to change.")
	case r.GetRevision() != nil:
		return Refusal("Claude is already changing a file.")
	}
	e := say(r, factoryv1.From_FROM_DEVELOPER, fmt.Sprintf("About %s: %s", path, text), now)
	if Current(r).GetStep() == r.GetDocuments()[i].GetStep() && Needs(r) == Claude {
		Post(r, doer(r), fmt.Sprintf("The developer asks for a change to the file %s: %s", path, text), e.GetId())
		return nil
	}
	r.Revision = &factoryv1.Revision{Id: "change-" + rand.Text()[:8], Path: path, Text: text}
	Post(r, doer(r), revisionText(r.GetRevision()), e.GetId()).Id = r.GetRevision().GetId()
	return nil
}
