package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"testing"

	"connectrpc.com/connect"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/gen/factory/v1/factoryv1connect"
	"github.com/c18t-com/ai-node-factory/server/library"
	"github.com/c18t-com/ai-node-factory/server/workflow"
)

func TestWorkflowCalls(t *testing.T) {
	t.Parallel()
	folder := t.TempDir()
	workflows, err := library.Open(folder)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = workflows.Close() })
	routes := http.NewServeMux()
	routes.Handle(newWorkflowHandler(&app{library: workflows, ctx: t.Context()}))
	server := httptest.NewServer(routes)
	t.Cleanup(server.Close)
	page := factoryv1connect.NewWorkflowServiceClient(server.Client(), server.URL)

	content, err := os.ReadFile("workflow/testdata/complete.json")
	if err != nil {
		t.Fatal(err)
	}
	imported, err := page.ImportWorkflow(
		t.Context(),
		connect.NewRequest(&factoryv1.ImportWorkflowRequest{File: content}),
	)
	if err != nil {
		t.Fatal(err)
	}
	id := imported.Msg.GetId()

	watch, err := page.WatchWorkflow(t.Context(), connect.NewRequest(&factoryv1.WatchWorkflowRequest{Id: id}))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = watch.Close() })
	receive := func(name string, state factoryv1.SaveState) *factoryv1.WatchWorkflowResponse {
		t.Helper()
		if !watch.Receive() {
			t.Fatal(watch.Err())
		}
		if got := watch.Msg(); got.GetWorkflow().GetName() != name || got.GetSaveState() != state {
			t.Fatalf("got %q, %v; want %q, %v", got.GetWorkflow().GetName(), got.GetSaveState(), name, state)
		}
		return watch.Msg()
	}
	first := receive("Complete", factoryv1.SaveState_SAVE_STATE_SAVED)
	gone := func(p *factoryv1.Problem) bool { return p.GetText() == "The chosen workflow no longer exists" }
	if !slices.ContainsFunc(first.GetProblems(), gone) {
		t.Errorf("got problems %v; want the missing workflow", first.GetProblems())
	}

	rename := func(l *library.Library, name string) {
		t.Helper()
		err := l.Edit(id, func(w *factoryv1.Workflow) error {
			w.Name = name
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	another, err := library.Open(folder)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = another.Close() })
	rename(another, "Theirs")
	rename(workflows, "Mine")
	receive("Mine", factoryv1.SaveState_SAVE_STATE_CHANGED_ELSEWHERE)
	copied, err := page.KeepAsCopy(t.Context(), connect.NewRequest(&factoryv1.KeepAsCopyRequest{Id: id}))
	if err != nil {
		t.Fatal(err)
	}
	receive("Theirs", factoryv1.SaveState_SAVE_STATE_SAVED)

	exported, err := page.ExportWorkflow(
		t.Context(), connect.NewRequest(&factoryv1.ExportWorkflowRequest{Id: copied.Msg.GetId()}))
	if err != nil {
		t.Fatal(err)
	}
	if w, err := workflow.Parse(exported.Msg.GetFile()); err != nil || w.GetName() != "Mine (copy)" || w.GetId() != "" {
		t.Errorf("got %v, %v; want the copy without its id", w, err)
	}

	rename(another, "Theirs again")
	rename(workflows, "Mine again")
	receive("Mine again", factoryv1.SaveState_SAVE_STATE_CHANGED_ELSEWHERE)
	if _, err := page.LoadOtherVersion(
		t.Context(), connect.NewRequest(&factoryv1.LoadOtherVersionRequest{Id: id})); err != nil {
		t.Fatal(err)
	}
	receive("Theirs again", factoryv1.SaveState_SAVE_STATE_SAVED)

	_, err = page.ImportWorkflow(t.Context(), connect.NewRequest(&factoryv1.ImportWorkflowRequest{File: []byte("{}")}))
	refused, ok := err.(*connect.Error)
	if !ok || refused.Code() != connect.CodeInvalidArgument || refused.Message() != workflow.ErrNotWorkflow.Error() {
		t.Errorf("got %v; want %v", err, workflow.ErrNotWorkflow)
	}
	_, err = page.ExportWorkflow(t.Context(), connect.NewRequest(&factoryv1.ExportWorkflowRequest{Id: "GONE"}))
	if connect.CodeOf(err) != connect.CodeNotFound {
		t.Errorf("got %v; want not found", err)
	}
}
