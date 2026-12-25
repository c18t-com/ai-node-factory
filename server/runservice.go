package main

import (
	"context"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/proto"

	"github.com/c18t-com/ai-node-factory/server/canvas"
	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/run"
	"github.com/c18t-com/ai-node-factory/server/runs"
)

type runHandler struct{ *app }

func runError(err error) error {
	if err == nil {
		return nil
	}
	refusal, ok := errors.AsType[run.Refusal](err)
	switch {
	case ok:
		return connect.NewError(connect.CodeFailedPrecondition, refusal)
	case errors.Is(err, run.ErrAnswered):
		return connect.NewError(connect.CodeAlreadyExists, err)
	case errors.Is(err, runs.ErrNotFound):
		return connect.NewError(connect.CodeNotFound, err)
	case errors.Is(err, errNotOurs), errors.Is(err, runs.ErrTaken):
		return connect.NewError(connect.CodeFailedPrecondition, err)
	default:
		return connect.NewError(connect.CodeInternal, err)
	}
}

// answered gives an empty answer to a call that only changes something.
func answered[M any](err error) (*connect.Response[M], error) {
	if err != nil {
		return nil, runError(err)
	}
	return connect.NewResponse(new(M)), nil
}

func (h runHandler) StartRun(
	_ context.Context, req *connect.Request[factoryv1.StartRunRequest],
) (*connect.Response[factoryv1.StartRunResponse], error) {
	if strings.TrimSpace(req.Msg.GetRequest()) == "" {
		return nil, runError(run.Refusal("Write a request first."))
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	w, problems := h.library.Find(req.Msg.GetWorkflow())
	if w == nil {
		return nil, runError(run.Refusal("This workflow no longer exists."))
	}
	if len(problems) > 0 {
		return nil, runError(run.Refusal("This workflow is not complete."))
	}
	left := slices.DeleteFunc(h.library.ToAccept(w.GetId()), func(c string) bool {
		return slices.Contains(req.Msg.GetAccepted(), c)
	})
	if len(left) > 0 {
		return connect.NewResponse(&factoryv1.StartRunResponse{ToAccept: h.library.ToAccept(w.GetId())}), nil
	}
	if len(req.Msg.GetAccepted()) > 0 {
		if err := h.library.Accept(w.GetId(), req.Msg.GetAccepted()); err != nil {
			return nil, runError(err)
		}
	}
	r := run.Start(w, req.Msg.GetRequest(), h.folder, time.Now())
	if err := errors.Join(h.start(r), h.settings.change(func(s *settingsFile) {
		s.Drafts[h.folder] = &draftOfFile{Workflow: w.GetId()}
	}), h.settle()); err != nil {
		return nil, runError(err)
	}
	return connect.NewResponse(&factoryv1.StartRunResponse{Id: r.GetId()}), nil
}

func (h runHandler) WatchRun(
	ctx context.Context,
	req *connect.Request[factoryv1.WatchRunRequest],
	out *connect.ServerStream[factoryv1.WatchRunResponse],
) error {
	var sent *factoryv1.WatchRunResponse
	for {
		h.mu.Lock()
		now, err := h.view(req.Msg.GetId(), req.Msg.GetFolded())
		changed := h.changed
		h.mu.Unlock()
		if err != nil {
			return runError(err)
		}
		if !proto.Equal(now, sent) {
			if err := out.Send(now); err != nil {
				return err
			}
			sent = now
		}
		select {
		case <-changed:
		case <-ctx.Done():
			return nil
		case <-h.ctx.Done():
			return nil
		}
	}
}

func (h runHandler) AnswerRun(
	_ context.Context, req *connect.Request[factoryv1.AnswerRunRequest],
) (*connect.Response[factoryv1.AnswerRunResponse], error) {
	return answered[factoryv1.AnswerRunResponse](h.change(req.Msg.GetId(), func(r *factoryv1.Run) error {
		return run.Answer(r, req.Msg.GetAnswer(), time.Now())
	}))
}

func (h runHandler) TellRun(
	_ context.Context, req *connect.Request[factoryv1.TellRunRequest],
) (*connect.Response[factoryv1.TellRunResponse], error) {
	return answered[factoryv1.TellRunResponse](h.change(req.Msg.GetId(), func(r *factoryv1.Run) error {
		return run.Tell(r, req.Msg.GetText(), time.Now())
	}))
}

// chain is a run and those that its steps wait for.
func (a *app) chain(id string) []*factoryv1.Run {
	var all []*factoryv1.Run
	for r := a.find(id); r != nil; r = a.childOf(r) {
		all = append(all, r)
	}
	return all
}

func (a *app) changeChain(id string, apply func(*factoryv1.Run) error) error {
	all := a.chain(id)
	if len(all) == 0 {
		return errNotOurs
	}
	for _, r := range slices.Backward(all) {
		if err := a.replace(r.GetId(), apply); err != nil {
			return err
		}
	}
	return a.settle()
}

func (h runHandler) PauseRun(
	_ context.Context, req *connect.Request[factoryv1.PauseRunRequest],
) (*connect.Response[factoryv1.PauseRunResponse], error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return answered[factoryv1.PauseRunResponse](h.changeChain(req.Msg.GetId(), func(r *factoryv1.Run) error {
		run.PauseRun(r, factoryv1.Pause_PAUSE_PAGE)
		return nil
	}))
}

func (h runHandler) ResumeRun(
	_ context.Context, req *connect.Request[factoryv1.ResumeRunRequest],
) (*connect.Response[factoryv1.ResumeRunResponse], error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return answered[factoryv1.ResumeRunResponse](h.resume(req.Msg.GetId()))
}

// resume goes on with a run. When another one is in progress, it waits for its turn.
func (a *app) resume(id string) error {
	r := a.find(id)
	if r == nil {
		if err := a.take(id); err != nil {
			return err
		}
	}
	busy := a.active()
	if busy != nil &&
		!slices.ContainsFunc(a.chain(id), func(r *factoryv1.Run) bool { return r.GetId() == busy.GetId() }) &&
		!a.find(id).GetAlone() {
		if a.find(id).GetQueued() {
			return run.Refusal("Another run is in progress in this session: pause it first.")
		}
		return errors.Join(a.replace(id, func(r *factoryv1.Run) error {
			run.Resume(r)
			r.Queued = true
			return nil
		}), a.settle())
	}
	return a.changeChain(id, func(r *factoryv1.Run) error {
		if r.GetQueued() {
			return a.begin(r)
		}
		run.Resume(r)
		return nil
	})
}

// take makes this session follow a run whose session is over, with the runs that its steps started.
func (a *app) take(id string) error {
	saved, err := a.disk.Load(id)
	if err != nil {
		return err
	}
	if saved.GetFolder() != a.folder {
		return run.Refusal("This run belongs to another folder.")
	}
	family := []string{id}
	for _, v := range saved.GetVisits() {
		if v.GetChild() != "" {
			family = append(family, v.GetChild())
		}
	}
	for i, member := range family {
		r, err := a.disk.Take(member, func(r *factoryv1.Run) {
			if !run.Ended(r) && !r.GetQueued() && r.GetPause() == factoryv1.Pause_PAUSE_UNSPECIFIED {
				r.Pause = factoryv1.Pause_PAUSE_SESSION_ENDED
			}
		})
		if err != nil {
			if i == 0 {
				return err
			}
			continue
		}
		a.ours = append(a.ours, r)
	}
	return nil
}

func (h runHandler) EndRun(
	_ context.Context, req *connect.Request[factoryv1.EndRunRequest],
) (*connect.Response[factoryv1.EndRunResponse], error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.find(req.Msg.GetId()) == nil {
		if err := h.take(req.Msg.GetId()); err != nil {
			return nil, runError(err)
		}
	}
	return answered[factoryv1.EndRunResponse](h.changeChain(req.Msg.GetId(), func(r *factoryv1.Run) error {
		run.End(r, time.Now())
		return nil
	}))
}

func (h runHandler) ReconsiderRun(
	_ context.Context, req *connect.Request[factoryv1.ReconsiderRunRequest],
) (*connect.Response[factoryv1.ReconsiderRunResponse], error) {
	return answered[factoryv1.ReconsiderRunResponse](h.change(req.Msg.GetId(), func(r *factoryv1.Run) error {
		return run.Reconsider(r, req.Msg.GetVisit(), time.Now())
	}))
}

func (h runHandler) ReviseDocument(
	_ context.Context, req *connect.Request[factoryv1.ReviseDocumentRequest],
) (*connect.Response[factoryv1.ReviseDocumentResponse], error) {
	return answered[factoryv1.ReviseDocumentResponse](h.change(req.Msg.GetId(), func(r *factoryv1.Run) error {
		return run.Revise(r, req.Msg.GetPath(), req.Msg.GetText(), time.Now())
	}))
}

func (h runHandler) ReadDocument(
	_ context.Context, req *connect.Request[factoryv1.ReadDocumentRequest],
) (*connect.Response[factoryv1.ReadDocumentResponse], error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	r, err := h.load(req.Msg.GetId())
	if err != nil {
		return nil, runError(err)
	}
	content, err := h.version(r, req.Msg.GetPath(), int(req.Msg.GetVersion()))
	if err != nil {
		return nil, runError(err)
	}
	res := &factoryv1.ReadDocumentResponse{Content: content}
	if before := int(req.Msg.GetVersion()) - 1; before > 0 {
		previous, err := h.version(r, req.Msg.GetPath(), before)
		if err != nil {
			return nil, runError(err)
		}
		res.NewLines = newLines(previous, content)
	}
	return connect.NewResponse(res), nil
}

// version reads the copy of a file as it was, from 1.
func (a *app) version(r *factoryv1.Run, file string, number int) ([]byte, error) {
	for _, d := range r.GetDocuments() {
		if d.GetPath() == file && number >= 1 && number <= len(d.GetVersions()) {
			return a.disk.ReadCopy(r.GetId(), d.GetVersions()[number-1].GetCopy())
		}
	}
	return nil, runs.ErrNotFound
}

// page gives a web page written during a run. It is confined: it can reach neither the app nor the network.
func (a *app) page(w http.ResponseWriter, r *http.Request) {
	ask := r.URL.Query()
	number, _ := strconv.Atoi(ask.Get("version"))
	a.mu.Lock()
	content, err := func() ([]byte, error) {
		shown, err := a.load(ask.Get("run"))
		if err != nil || shown.GetFolder() != a.folder {
			return nil, runs.ErrNotFound
		}
		return a.version(shown, ask.Get("path"), number)
	}()
	a.mu.Unlock()
	if err != nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Security-Policy", "sandbox allow-scripts; default-src 'unsafe-inline' data: blob:; "+
		"form-action 'none'; base-uri 'none'; frame-ancestors 'self'")
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write(content)
}

func (h runHandler) DeleteRun(
	_ context.Context, req *connect.Request[factoryv1.DeleteRunRequest],
) (*connect.Response[factoryv1.DeleteRunResponse], error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return answered[factoryv1.DeleteRunResponse](h.delete(req.Msg.GetId()))
}

func (a *app) delete(id string) error {
	r, err := a.load(id)
	if err != nil {
		return err
	}
	switch {
	case r.GetFolder() != a.folder:
		return runs.ErrNotFound
	case a.find(id) == nil && !run.Ended(r) && a.disk.Alive(r.GetOwner()):
		return runs.ErrTaken
	case a.find(id) != nil && !run.Ended(r):
		if err := a.changeChain(id, func(r *factoryv1.Run) error {
			run.End(r, time.Now())
			return nil
		}); err != nil {
			return err
		}
	}
	if err := a.disk.Delete(id); err != nil {
		return err
	}
	a.ours = slices.DeleteFunc(a.ours, func(r *factoryv1.Run) bool { return r.GetId() == id })
	return a.settle()
}

func (h runHandler) RestoreRun(
	_ context.Context, req *connect.Request[factoryv1.RestoreRunRequest],
) (*connect.Response[factoryv1.RestoreRunResponse], error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return answered[factoryv1.RestoreRunResponse](errors.Join(h.disk.Restore(req.Msg.GetId()), h.settle()))
}

// load gives a run of this session, or one of the disk.
func (a *app) load(id string) (*factoryv1.Run, error) {
	if r := a.find(id); r != nil {
		return r, nil
	}
	return a.disk.Load(id)
}

// view is what the page shows of a run. The lock is held.
func (a *app) view(id string, folded map[string]bool) (*factoryv1.WatchRunResponse, error) {
	r, err := a.load(id)
	if err != nil {
		return nil, err
	}
	if r.GetFolder() != a.folder {
		return nil, runs.ErrNotFound
	}
	ours := a.find(id) != nil
	shown := proto.CloneOf(r)
	shown.Mail, shown.Grants, shown.Owner = nil, nil, ""
	for _, d := range shown.GetDocuments() {
		_, err := os.Stat(filepath.Join(r.GetFolder(), d.GetPath()))
		d.Gone = errors.Is(err, os.ErrNotExist)
	}
	if !ours && !run.Ended(r) && r.GetPause() == factoryv1.Pause_PAUSE_UNSPECIFIED {
		shown.Pause = factoryv1.Pause_PAUSE_SESSION_ENDED
	}
	for group, fold := range folded {
		canvas.Fold(shown.GetWorkflow(), group, fold)
	}
	v := &factoryv1.WatchRunResponse{
		Run: shown, State: a.state(r), Steps: run.StepStates(shown, a.state(r)), Drawing: run.Drawing(shown),
		InTerminal: a.inTerminal[id], Ours: ours, Asked: a.asked(r), Title: title(r),
	}
	if v.GetState() == factoryv1.RunState_RUN_STATE_WORKING {
		v.Doing = run.DoingNow(shown)
	}
	if parent, err := a.load(r.GetParent()); r.GetParent() != "" && err == nil {
		v.ParentTitle = title(parent)
	}
	return v, nil
}

// title names a run. Those that a step started have the same request as the first one, so they take another name.
func title(r *factoryv1.Run) string {
	if r.GetParent() != "" {
		return r.GetWorkflow().GetName()
	}
	first, _, _ := strings.Cut(strings.TrimSpace(r.GetRequest()), "\n")
	return first
}

// state is the group of a run in the page. A run whose step waits for another one is as that one is.
func (a *app) state(r *factoryv1.Run) factoryv1.RunState {
	switch {
	case r.GetStopped():
		return factoryv1.RunState_RUN_STATE_STOPPED
	case run.Ended(r):
		return factoryv1.RunState_RUN_STATE_FINISHED
	case a.find(r.GetId()) == nil:
		return factoryv1.RunState_RUN_STATE_PAUSED
	case r.GetQueued():
		return factoryv1.RunState_RUN_STATE_QUEUED
	case r.GetPause() != factoryv1.Pause_PAUSE_UNSPECIFIED:
		return factoryv1.RunState_RUN_STATE_PAUSED
	case len(r.GetAsks()) > 0, a.inTerminal[r.GetId()] != "":
		return factoryv1.RunState_RUN_STATE_WAITING
	}
	if child := a.childOf(r); child != nil {
		return a.state(child)
	}
	return factoryv1.RunState_RUN_STATE_WORKING
}
