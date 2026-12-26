package main

import (
	"context"
	"errors"
	"net/http"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/proto"

	"github.com/c18t-com/ai-node-factory/server/canvas"
	"github.com/c18t-com/ai-node-factory/server/editor"
	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/gen/factory/v1/factoryv1connect"
	"github.com/c18t-com/ai-node-factory/server/library"
	"github.com/c18t-com/ai-node-factory/server/run"
	"github.com/c18t-com/ai-node-factory/server/workflow"
)

const largestImport = 10 << 20

type workflowHandler struct{ *app }

func newWorkflowHandler(a *app) (string, http.Handler) {
	return factoryv1connect.NewWorkflowServiceHandler(workflowHandler{a}, connect.WithReadMaxBytes(largestImport))
}

func workflowError(err error) error {
	if refusal, ok := errors.AsType[workflow.Refusal](err); ok {
		return connect.NewError(connect.CodeInvalidArgument, refusal)
	}
	if refusal, ok := errors.AsType[run.Refusal](err); ok {
		return connect.NewError(connect.CodeInvalidArgument, refusal)
	}
	if errors.Is(err, library.ErrNotFound) {
		return connect.NewError(connect.CodeNotFound, err)
	}
	return connect.NewError(connect.CodeInternal, err)
}

func (h workflowHandler) WatchWorkflow(
	ctx context.Context,
	req *connect.Request[factoryv1.WatchWorkflowRequest],
	out *connect.ServerStream[factoryv1.WatchWorkflowResponse],
) error {
	stop, err := h.library.Watch(req.Msg.GetId())
	if err != nil {
		return workflowError(err)
	}
	defer stop()
	var sent *factoryv1.WatchWorkflowResponse
	for {
		view, changed, err := h.library.Get(req.Msg.GetId())
		if err != nil {
			return workflowError(err)
		}
		h.mu.Lock()
		said, err := h.conversation(view)
		answered := h.changed
		h.mu.Unlock()
		if err != nil {
			return workflowError(err)
		}
		now := &factoryv1.WatchWorkflowResponse{
			Workflow: view.Workflow, Problems: view.Problems, SaveState: view.State,
			Drawing: canvas.Draw(proto.CloneOf(view.Workflow), nil, nil),
			Version: view.Version, CanUndo: view.CanUndo, CanRedo: view.CanRedo,
			Conversation: said, Uses: workflow.Uses(view.Workflow),
		}
		// Another workflow changed, which may only concern this one through its problems.
		if !proto.Equal(now, sent) {
			if err := out.Send(now); err != nil {
				return err
			}
			sent = now
		}
		select {
		case <-changed:
		case <-answered:
		case <-ctx.Done():
			return nil
		case <-h.ctx.Done():
			return nil
		}
	}
}

func (h workflowHandler) LoadOtherVersion(
	_ context.Context, req *connect.Request[factoryv1.LoadOtherVersionRequest],
) (*connect.Response[factoryv1.LoadOtherVersionResponse], error) {
	if err := h.library.LoadOther(req.Msg.GetId()); err != nil {
		return nil, workflowError(err)
	}
	return connect.NewResponse(&factoryv1.LoadOtherVersionResponse{}), nil
}

func (h workflowHandler) KeepAsCopy(
	_ context.Context, req *connect.Request[factoryv1.KeepAsCopyRequest],
) (*connect.Response[factoryv1.KeepAsCopyResponse], error) {
	id, err := h.library.KeepAsCopy(req.Msg.GetId())
	if err != nil {
		return nil, workflowError(err)
	}
	return connect.NewResponse(&factoryv1.KeepAsCopyResponse{Id: id}), nil
}

func (h workflowHandler) ExportWorkflow(
	_ context.Context, req *connect.Request[factoryv1.ExportWorkflowRequest],
) (*connect.Response[factoryv1.ExportWorkflowResponse], error) {
	file, err := h.library.Export(req.Msg.GetId())
	if err != nil {
		return nil, workflowError(err)
	}
	return connect.NewResponse(&factoryv1.ExportWorkflowResponse{File: file}), nil
}

func (h workflowHandler) ImportWorkflow(
	_ context.Context, req *connect.Request[factoryv1.ImportWorkflowRequest],
) (*connect.Response[factoryv1.ImportWorkflowResponse], error) {
	id, err := h.library.Import(req.Msg.GetFile())
	if err != nil {
		return nil, workflowError(err)
	}
	return connect.NewResponse(&factoryv1.ImportWorkflowResponse{Id: id}), nil
}

func (h workflowHandler) CreateWorkflow(
	context.Context, *connect.Request[factoryv1.CreateWorkflowRequest],
) (*connect.Response[factoryv1.CreateWorkflowResponse], error) {
	id, err := h.library.Create()
	if err != nil {
		return nil, workflowError(err)
	}
	return connect.NewResponse(&factoryv1.CreateWorkflowResponse{Id: id}), nil
}

func (h workflowHandler) DeleteWorkflow(
	_ context.Context, req *connect.Request[factoryv1.DeleteWorkflowRequest],
) (*connect.Response[factoryv1.DeleteWorkflowResponse], error) {
	if err := h.library.Delete(req.Msg.GetId()); err != nil {
		return nil, workflowError(err)
	}
	return connect.NewResponse(&factoryv1.DeleteWorkflowResponse{}), nil
}

func (h workflowHandler) RestoreWorkflow(
	_ context.Context, req *connect.Request[factoryv1.RestoreWorkflowRequest],
) (*connect.Response[factoryv1.RestoreWorkflowResponse], error) {
	if err := h.library.Restore(req.Msg.GetId()); err != nil {
		return nil, workflowError(err)
	}
	return connect.NewResponse(&factoryv1.RestoreWorkflowResponse{}), nil
}

func (h workflowHandler) EditWorkflow(
	_ context.Context, req *connect.Request[factoryv1.EditWorkflowRequest],
) (*connect.Response[factoryv1.EditWorkflowResponse], error) {
	var added []string
	version, err := h.library.EditInGesture(req.Msg.GetId(), req.Msg.GetGesture(),
		func(w *factoryv1.Workflow) (err error) {
			added, err = editor.Apply(w, req.Msg.GetEdit())
			return err
		})
	if err != nil {
		return nil, workflowError(err)
	}
	return connect.NewResponse(&factoryv1.EditWorkflowResponse{Version: version, Added: added}), nil
}

func (h workflowHandler) UndoEdit(
	_ context.Context, req *connect.Request[factoryv1.UndoEditRequest],
) (*connect.Response[factoryv1.UndoEditResponse], error) {
	if err := h.library.Undo(req.Msg.GetId()); err != nil {
		return nil, workflowError(err)
	}
	return connect.NewResponse(&factoryv1.UndoEditResponse{}), nil
}

func (h workflowHandler) RedoEdit(
	_ context.Context, req *connect.Request[factoryv1.RedoEditRequest],
) (*connect.Response[factoryv1.RedoEditResponse], error) {
	if err := h.library.Redo(req.Msg.GetId()); err != nil {
		return nil, workflowError(err)
	}
	return connect.NewResponse(&factoryv1.RedoEditResponse{}), nil
}

func (h workflowHandler) SendMessage(
	_ context.Context, req *connect.Request[factoryv1.SendMessageRequest],
) (*connect.Response[factoryv1.SendMessageResponse], error) {
	if err := h.sendMessage(req.Msg.GetWorkflow(), req.Msg.GetText(), req.Msg.GetStep()); err != nil {
		return nil, workflowError(err)
	}
	return connect.NewResponse(&factoryv1.SendMessageResponse{}), nil
}

func (h workflowHandler) SendAgain(
	_ context.Context, req *connect.Request[factoryv1.SendAgainRequest],
) (*connect.Response[factoryv1.SendAgainResponse], error) {
	if err := h.sendAgain(req.Msg.GetWorkflow()); err != nil {
		return nil, workflowError(err)
	}
	return connect.NewResponse(&factoryv1.SendAgainResponse{}), nil
}
