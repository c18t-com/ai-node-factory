package main

import (
	"cmp"
	"context"
	"fmt"
	"path/filepath"
	"slices"
	"time"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"

	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/library"
	"github.com/c18t-com/ai-node-factory/server/run"
)

type sessionHandler struct{ *app }

func (h sessionHandler) WatchSession(
	ctx context.Context,
	_ *connect.Request[factoryv1.WatchSessionRequest],
	out *connect.ServerStream[factoryv1.WatchSessionResponse],
) error {
	var sent *factoryv1.WatchSessionResponse
	for {
		h.mu.Lock()
		now, workflows, err := h.surroundings()
		changed := h.changed
		h.mu.Unlock()
		if err != nil {
			return connect.NewError(connect.CodeInternal, err)
		}
		if !proto.Equal(now, sent) {
			if err := out.Send(now); err != nil {
				return err
			}
			sent = now
		}
		select {
		case <-changed:
		case <-workflows:
		case <-ctx.Done():
			return nil
		case <-h.ctx.Done():
			return nil
		}
	}
}

func (a *app) surroundings() (*factoryv1.WatchSessionResponse, <-chan struct{}, error) {
	workflows, changed, err := a.library.List()
	if err != nil {
		return nil, nil, err
	}
	shown, err := a.shownRuns()
	if err != nil {
		return nil, nil, err
	}
	draft := a.settings.draft(a.folder)
	s := &factoryv1.WatchSessionResponse{
		Folder: filepath.Base(a.folder), Listening: a.hears(), Arrangement: a.settings.arrangement(),
		Draft: &factoryv1.Draft{Request: draft.Request, Workflow: draft.Workflow},
	}
	for _, r := range shown {
		s.Runs = append(s.GetRuns(), a.line(r))
	}
	// Those that wait for the developer first, then the newest ones.
	slices.SortStableFunc(s.GetRuns(), func(x, y *factoryv1.RunLine) int {
		return cmp.Or(
			cmp.Compare(x.GetState(), y.GetState()),
			y.GetStartedAt().AsTime().Compare(x.GetStartedAt().AsTime()),
		)
	})
	for _, w := range workflows {
		s.Workflows = append(s.GetWorkflows(), card(w))
	}
	if !slices.ContainsFunc(s.GetWorkflows(), func(c *factoryv1.WorkflowCard) bool {
		return c.GetPreview().GetId() == draft.Workflow
	}) {
		s.Draft.Workflow = ""
		if len(s.GetWorkflows()) > 0 {
			s.Draft.Workflow = s.GetWorkflows()[0].GetPreview().GetId()
		}
	}
	s.Title = a.pageTitle(s)
	return s, changed, nil
}

// shownRuns are those of this session, and those of its folder that no session follows.
func (a *app) shownRuns() ([]*factoryv1.Run, error) {
	all, err := a.disk.List()
	if err != nil {
		return nil, err
	}
	shown := slices.Clone(a.ours)
	for _, r := range all {
		if r.GetFolder() == a.folder && a.find(r.GetId()) == nil && (run.Ended(r) || !a.disk.Alive(r.GetOwner())) {
			shown = append(shown, r)
		}
	}
	return shown, nil
}

// pageTitle tells the tabs of several sessions on one folder apart: by what they do, or else by their name.
func (a *app) pageTitle(s *factoryv1.WatchSessionResponse) string {
	waiting := 0
	mark := "session " + a.disk.Owner()[:4]
	for _, r := range slices.Backward(a.ours) {
		if r.GetParent() == "" {
			mark = title(r)
			break
		}
	}
	for _, line := range s.GetRuns() {
		if line.GetState() == factoryv1.RunState_RUN_STATE_WAITING {
			waiting++
		}
	}
	text := s.GetFolder() + " · " + mark
	if waiting > 0 {
		text = fmt.Sprintf("(%d) %s", waiting, text)
	}
	return text
}

func (a *app) hears() factoryv1.Listening {
	r := a.active()
	switch {
	case r != nil && run.Needs(r) == run.Claude && (a.listening == 0 || !run.Doing(r, "")):
		return factoryv1.Listening_LISTENING_WORKING
	case a.listening > 0:
		return factoryv1.Listening_LISTENING_WAITING
	case time.Since(a.lastCall) < silence:
		return factoryv1.Listening_LISTENING_WORKING
	default:
		return factoryv1.Listening_LISTENING_NOT
	}
}

func (a *app) line(r *factoryv1.Run) *factoryv1.RunLine {
	line := &factoryv1.RunLine{
		Id: r.GetId(), Title: title(r), Workflow: r.GetWorkflow().GetName(), State: a.state(r),
		StartedAt: r.GetStartedAt(), Parent: r.GetParent(),
	}
	run.Line(r, line)
	switch line.GetState() {
	case factoryv1.RunState_RUN_STATE_WAITING:
		deepest := r
		for child := a.childOf(deepest); child != nil; child = a.childOf(deepest) {
			deepest = child
		}
		if len(deepest.GetAsks()) > 0 {
			line.Status = run.Asked(deepest.GetAsks()[0])
		} else {
			line.Status = "Answer in the terminal"
		}
	case factoryv1.RunState_RUN_STATE_QUEUED:
		line.Status = "Waits for its turn"
	case factoryv1.RunState_RUN_STATE_FINISHED:
		line.Status = "Finished"
	case factoryv1.RunState_RUN_STATE_STOPPED:
		line.Status = "Stopped"
	case factoryv1.RunState_RUN_STATE_PAUSED:
		line.Status = "Paused"
	default:
		line.Status = line.GetCurrent()
	}
	return line
}

func card(v library.View) *factoryv1.WorkflowCard {
	c := &factoryv1.WorkflowCard{
		Preview: &factoryv1.Workflow{
			Id:     v.Workflow.GetId(),
			Name:   v.Workflow.GetName(),
			Links:  v.Workflow.GetLinks(),
			Groups: v.Workflow.GetGroups(),
		},
		Subtitle: v.Workflow.GetDescription(),
		Problems: uint32(len(v.Problems)),
	}
	if c.GetSubtitle() == "" {
		c.Subtitle = fmt.Sprintf("%d steps", len(v.Workflow.GetSteps()))
	}
	for _, s := range v.Workflow.GetSteps() {
		light := &factoryv1.Step{Id: s.GetId(), Name: s.GetName(), Position: s.GetPosition()}
		switch s.GetKind().(type) {
		case *factoryv1.Step_Start:
			c.Mentions = s.GetStart().GetMentions()
			light.Kind = &factoryv1.Step_Start{Start: &factoryv1.Start{}}
		case *factoryv1.Step_Claude:
			light.Kind = &factoryv1.Step_Claude{Claude: &factoryv1.ClaudeStep{}}
		case *factoryv1.Step_Intersection:
			// The outputs of an intersection are its paths.
			light.Kind = &factoryv1.Step_Intersection{Intersection: s.GetIntersection()}
		case *factoryv1.Step_Check:
			light.Kind = &factoryv1.Step_Check{Check: &factoryv1.Check{}}
		case *factoryv1.Step_Approval:
			light.Kind = &factoryv1.Step_Approval{Approval: &factoryv1.Approval{}}
		case *factoryv1.Step_RunWorkflow:
			light.Kind = &factoryv1.Step_RunWorkflow{RunWorkflow: &factoryv1.RunWorkflow{}}
		case *factoryv1.Step_End:
			light.Kind = &factoryv1.Step_End{End: &factoryv1.End{}}
		}
		c.Preview.Steps = append(c.Preview.GetSteps(), light)
	}
	return c
}

func (h sessionHandler) SetArrangement(
	_ context.Context, req *connect.Request[factoryv1.SetArrangementRequest],
) (*connect.Response[factoryv1.SetArrangementResponse], error) {
	arrangement, err := protojson.Marshal(req.Msg.GetArrangement())
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, err)
	}
	return answered[factoryv1.SetArrangementResponse](h.keep(func(s *settingsFile) { s.Arrangement = arrangement }))
}

func (h sessionHandler) SetDraft(
	_ context.Context, req *connect.Request[factoryv1.SetDraftRequest],
) (*connect.Response[factoryv1.SetDraftResponse], error) {
	d := req.Msg.GetDraft()
	return answered[factoryv1.SetDraftResponse](h.keep(func(s *settingsFile) {
		s.Drafts[h.folder] = &draftOfFile{Request: d.GetRequest(), Workflow: d.GetWorkflow()}
	}))
}

func (a *app) keep(apply func(*settingsFile)) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	defer a.tell()
	return a.settings.change(apply)
}
