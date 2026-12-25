package workflow_test

import (
	"os"
	"slices"
	"strings"
	"testing"

	"google.golang.org/protobuf/proto"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/workflow"
)

// complete is a file with every kind of step, a loop, a group, and nothing left to fix.
func complete(t *testing.T) string {
	t.Helper()
	content, err := os.ReadFile("testdata/complete.json")
	if err != nil {
		t.Fatal(err)
	}
	return string(content)
}

func other(id string) *factoryv1.Workflow {
	if id == "OTHER" {
		return &factoryv1.Workflow{Id: id}
	}
	return nil
}

func TestCompleteWorkflow(t *testing.T) {
	w, err := workflow.Parse([]byte(complete(t)))
	if err != nil {
		t.Fatal(err)
	}
	if got := workflow.Problems(w, other); len(got) != 0 {
		t.Errorf("got problems %v; want none", got)
	}
	encoded, err := workflow.Encode(w)
	if err != nil {
		t.Fatal(err)
	}
	again, err := workflow.Parse(encoded)
	if err != nil {
		t.Fatal(err)
	}
	if !proto.Equal(w, again) {
		t.Errorf("got %v once written and read again; want %v", again, w)
	}
}

func TestWorkflowWithoutLinksIsReadable(t *testing.T) {
	encoded, err := workflow.Encode(&factoryv1.Workflow{Name: "New", Steps: []*factoryv1.Step{
		{Id: "start", Kind: &factoryv1.Step_Start{Start: &factoryv1.Start{}}},
	}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := workflow.Parse(encoded); err != nil {
		t.Errorf("got %v; want a workflow", err)
	}
}

func TestRefusals(t *testing.T) {
	for name, test := range map[string]struct {
		old, new string
		want     error
	}{
		"not JSON":                 {`{`, ``, workflow.ErrNotJSON},
		"no name":                  {`"name": "Complete"`, `"title": "Complete"`, workflow.ErrNotWorkflow},
		"no steps":                 {`"steps": [`, `"nodes": [`, workflow.ErrNotWorkflow},
		"no links":                 {`"links": [`, `"edges": [`, workflow.ErrNotWorkflow},
		"steps are not a list":     {`"steps": [`, `"steps": 3, "x": [`, workflow.ErrNotWorkflow},
		"unknown kind":             {`"end": {`, `"finish": {`, workflow.ErrStep},
		"no kind":                  {`"end": { "report": "What changed" }`, `"note": "x"`, workflow.ErrStep},
		"unknown setting":          {`"attempts": 5`, `"tries": 5`, workflow.ErrStep},
		"setting of a wrong type":  {`"attempts": 5`, `"attempts": "many"`, workflow.ErrStep},
		"unknown choice":           {`"FILE_RULE_SOME"`, `"FILE_RULE_MOST"`, workflow.ErrStep},
		"unknown choice, number":   {`"FILE_RULE_SOME"`, `99`, workflow.ErrStep},
		"unknown choice in a list": {`"SOURCE_FILES"`, `99`, workflow.ErrStep},
		"impossible position":      {`"x": 10`, `"x": "NaN"`, workflow.ErrStep},
		"position out of reach":    {`"x": 10`, `"x": 1e300`, workflow.ErrStep},
		"same step twice":          {`"id": "check"`, `"id": "build"`, workflow.ErrStep},
		"a single path":            {`, { "id": "small", "name": "Small", "condition": "It is small" }`, ``, workflow.ErrStep},
		"no start":                 {`"start": {`, `"end": {}, "x": {`, workflow.ErrStep},
		"two starts":               {`"end": { "report": "What changed" }`, `"start": {}`, workflow.ErrStart},
		"start replaced":           {`"start": { "mentions": ["Why"] }`, `"end": {}`, workflow.ErrStart},
		"link to a missing step":   {`"to": "done"`, `"to": "gone"`, workflow.ErrMissingStep},
		"link to the start":        {`"to": "done"`, `"to": "start"`, workflow.ErrLink},
		"link from no output":      {`"output": "approved"`, `"output": "maybe"`, workflow.ErrLink},
		"output linked twice":      {`"output": "fail"`, `"output": "pass"`, workflow.ErrLink},
		"group without a frame":    {`"box": {`, `"frame": {`, workflow.ErrGroup},
		"group of a missing step":  {`"steps": ["build", "check"]`, `"steps": ["gone"]`, workflow.ErrGroup},
		"step in a group twice":    {`"steps": ["build", "check"]`, `"steps": ["build", "build"]`, workflow.ErrGroup},
	} {
		t.Run(name, func(t *testing.T) {
			file := complete(t)
			if strings.Count(file, test.old) == 0 {
				t.Fatalf("%s is not in the file", test.old)
			}
			_, err := workflow.Parse([]byte(strings.Replace(file, test.old, test.new, 1)))
			if err != test.want {
				t.Errorf("got %v; want %v", err, test.want)
			}
		})
	}
}

func TestProblems(t *testing.T) {
	steps := func(w *factoryv1.Workflow) map[string]*factoryv1.Step {
		all := map[string]*factoryv1.Step{}
		for _, s := range w.GetSteps() {
			all[s.GetId()] = s
		}
		return all
	}
	unlink := func(w *factoryv1.Workflow, from, output string) {
		w.Links = slices.DeleteFunc(w.GetLinks(), func(l *factoryv1.Link) bool {
			return l.GetFrom() == from && l.GetOutput() == output
		})
	}
	for name, test := range map[string]struct {
		change func(*factoryv1.Workflow)
		step   string
		want   string
	}{
		"unreachable": {func(w *factoryv1.Workflow) {
			w.Steps = append(w.Steps, &factoryv1.Step{Id: "alone", Kind: &factoryv1.Step_End{End: &factoryv1.End{}}})
		}, "alone", "Nothing leads here"},
		"named output": {func(w *factoryv1.Workflow) { unlink(w, "check", "fail") }, "check", `"Fails" leads nowhere`},
		"single output": {func(w *factoryv1.Workflow) {
			unlink(w, "release", "out")
			unlink(w, "check", "fail")
			w.Links = append(w.Links, &factoryv1.Link{From: "check", Output: "fail", To: "done"})
		}, "release", "Leads nowhere"},
		"no instructions": {func(w *factoryv1.Workflow) {
			steps(w)["build"].GetClaude().Instructions = " "
		}, "build", "Claude has no instructions"},
		"no file": {func(w *factoryv1.Workflow) {
			steps(w)["build"].GetClaude().Paths = []string{" "}
		}, "build", "No file or folder is listed"},
		"no command": {func(w *factoryv1.Workflow) {
			steps(w)["check"].GetCheck().Commands = nil
		}, "check", "No command to run"},
		"empty command": {func(w *factoryv1.Workflow) {
			steps(w)["check"].GetCheck().Commands[0].Run = ""
		}, "check", "A command is empty"},
		"always passes": {func(w *factoryv1.Workflow) {
			for _, c := range steps(w)["check"].GetCheck().GetCommands() {
				c.MayFail = true
			}
		}, "check", "Every command may fail, so this check always passes"},
		"no condition": {func(w *factoryv1.Workflow) {
			steps(w)["size"].GetIntersection().Paths[0].Condition = ""
		}, "size", "A path has no condition, so Claude cannot choose it"},
		"no condition, but the developer chooses": {func(w *factoryv1.Workflow) {
			steps(w)["size"].GetIntersection().Paths[0].Condition = ""
			steps(w)["size"].GetIntersection().Doubt = factoryv1.Doubt_DOUBT_ALWAYS_ASK
		}, "", ""},
		"no workflow": {func(w *factoryv1.Workflow) {
			steps(w)["release"].GetRunWorkflow().WorkflowId = ""
		}, "release", "No workflow is chosen"},
		"workflow gone": {func(w *factoryv1.Workflow) {
			steps(w)["release"].GetRunWorkflow().WorkflowId = "GONE"
		}, "release", "The chosen workflow no longer exists"},
	} {
		t.Run(name, func(t *testing.T) {
			w, err := workflow.Parse([]byte(complete(t)))
			if err != nil {
				t.Fatal(err)
			}
			test.change(w)
			got := workflow.Problems(w, other)
			if test.want == "" && len(got) == 0 {
				return
			}
			if len(got) != 1 || got[0].GetStepId() != test.step || got[0].GetText() != test.want {
				t.Errorf("got %v; want %q on %q", got, test.want, test.step)
			}
		})
	}
}

func TestEndlessWorkflows(t *testing.T) {
	runs := func(id string, next ...string) *factoryv1.Workflow {
		w := &factoryv1.Workflow{Id: id}
		for _, to := range next {
			w.Steps = append(w.Steps, &factoryv1.Step{Id: "run " + to, Kind: &factoryv1.Step_RunWorkflow{
				RunWorkflow: &factoryv1.RunWorkflow{WorkflowId: to},
			}})
		}
		return w
	}
	for name, test := range map[string]struct {
		all  []*factoryv1.Workflow
		want bool
	}{
		"itself":              {[]*factoryv1.Workflow{runs("A", "A")}, true},
		"each other":          {[]*factoryv1.Workflow{runs("A", "B"), runs("B", "A")}, true},
		"further on":          {[]*factoryv1.Workflow{runs("A", "B"), runs("B", "C"), runs("C", "B")}, true},
		"the same one twice":  {[]*factoryv1.Workflow{runs("A", "B", "C"), runs("B", "C"), runs("C")}, false},
		"one that is missing": {[]*factoryv1.Workflow{runs("A", "B"), runs("B", "GONE")}, false},
	} {
		t.Run(name, func(t *testing.T) {
			find := func(id string) *factoryv1.Workflow {
				for _, w := range test.all {
					if w.GetId() == id {
						return w
					}
				}
				return nil
			}
			got := slices.ContainsFunc(workflow.Problems(test.all[0], find), func(p *factoryv1.Problem) bool {
				return p.GetText() == "This would start the same workflows forever"
			})
			if got != test.want {
				t.Errorf("got endless %v; want %v", got, test.want)
			}
		})
	}
}
