package main

import (
	"cmp"
	"context"
	"fmt"
	"path/filepath"
	"slices"
	"strings"
	"time"
	"unicode"

	"connectrpc.com/connect"
	"golang.org/x/text/unicode/norm"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"

	"github.com/c18t-com/ai-node-factory/server/canvas"
	factoryv1 "github.com/c18t-com/ai-node-factory/server/gen/factory/v1"
	"github.com/c18t-com/ai-node-factory/server/library"
	"github.com/c18t-com/ai-node-factory/server/run"
	"github.com/c18t-com/ai-node-factory/server/workflow"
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
			now = proto.CloneOf(now)
			now.Ended = true
			return out.Send(now)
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
	s.Sessions = a.sessionLines()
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
	case slices.ContainsFunc(a.questions, func(q *question) bool { return q.given }):
		return factoryv1.Listening_LISTENING_WORKING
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
		line.Status = a.asked(r)
	case factoryv1.RunState_RUN_STATE_QUEUED:
		line.Status = "Waits for its turn"
	case factoryv1.RunState_RUN_STATE_FINISHED:
		line.Status = "Finished"
	case factoryv1.RunState_RUN_STATE_STOPPED:
		line.Status = "Stopped"
	case factoryv1.RunState_RUN_STATE_PAUSED:
		line.Status = "Paused"
	default:
		line.Status = line.GetCurrent().GetName()
	}
	return line
}

// asked says what a run waits for from the developer, itself or through the run that its step started.
func (a *app) asked(r *factoryv1.Run) string {
	if a.state(r) != factoryv1.RunState_RUN_STATE_WAITING {
		return ""
	}
	for child := a.childOf(r); child != nil; child = a.childOf(r) {
		r = child
	}
	if len(r.GetAsks()) > 0 {
		return run.Asked(r.GetAsks()[0])
	}
	return "Answer in the terminal"
}

func card(v library.View) *factoryv1.WorkflowCard {
	w := v.Workflow
	c := &factoryv1.WorkflowCard{
		Preview: &factoryv1.Workflow{
			Id:     w.GetId(),
			Name:   cmp.Or(w.GetName(), "Untitled"),
			Links:  w.GetLinks(),
			Groups: w.GetGroups(),
		},
		Subtitle: w.GetDescription(),
		Problems: uint32(len(v.Problems)),
		Drawing:  canvas.Draw(proto.CloneOf(w), nil, nil),
	}
	if c.GetSubtitle() == "" {
		c.Subtitle = fmt.Sprintf("%d steps", len(w.GetSteps()))
	}
	for _, s := range w.GetSteps() {
		if s.GetStart() != nil {
			c.Mentions = s.GetStart().GetMentions()
		}
		c.Preview.Steps = append(c.Preview.GetSteps(), workflow.Bare(s))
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

func (h sessionHandler) Search(
	_ context.Context, req *connect.Request[factoryv1.SearchRequest],
) (*connect.Response[factoryv1.SearchResponse], error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	shown, err := h.shownRuns()
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, err)
	}
	workflows, _, err := h.library.List()
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, err)
	}
	wanted := plain(req.Msg.GetText())
	found := &factoryv1.SearchResponse{}
	for _, r := range shown {
		if strings.Contains(plain(title(r)+"\n"+r.GetRequest()), wanted) {
			found.Runs = append(found.GetRuns(), r.GetId())
		}
	}
	for _, s := range h.sessionLines() {
		if strings.Contains(plain(s.GetName()+" "+s.GetWorktree()), wanted) {
			found.Sessions = append(found.GetSessions(), s.GetId())
		}
	}
	for _, w := range workflows {
		if strings.Contains(plain(w.Workflow.GetName()), wanted) {
			found.Workflows = append(found.GetWorkflows(), w.Workflow.GetId())
		}
	}
	return connect.NewResponse(found), nil
}

// plain leaves out what a search does not look at: capitals, accents and spaces around.
func plain(text string) string {
	var kept strings.Builder
	for _, r := range norm.NFD.String(strings.ToLower(strings.TrimSpace(text))) {
		if !unicode.Is(unicode.Mn, r) {
			kept.WriteRune(r)
		}
	}
	return kept.String()
}
