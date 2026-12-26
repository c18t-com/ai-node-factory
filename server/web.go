package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"sync/atomic"
	"time"

	"github.com/c18t-com/ai-node-factory/server/gen/factory/v1/factoryv1connect"
)

//go:embed all:dist
var page embed.FS

// site is what the browser reaches. It only listens once the skill was started.
type site struct {
	address string
	// ticket opens the page once: it goes through the address, which other programs may see.
	ticket atomic.Pointer[string]
	// secret stays in the cookie of the browser.
	secret     string
	hookSecret string
	server     *http.Server
}

// close lets the pages know that the session is over, without waiting for them.
func (s *site) close() error {
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	_ = s.server.Shutdown(ctx)
	return s.server.Close()
}

// url opens the page: the ticket in it is exchanged for a cookie, then is worth nothing.
func (s *site) url() string {
	ticket := rand.Text()
	s.ticket.Store(&ticket)
	return "http://" + s.address + "/?ticket=" + ticket
}

func (s *site) cookie() string {
	_, port, _ := strings.Cut(s.address, ":")
	// Cookies are shared by every port of a machine.
	return "factory-" + port
}

// serve starts to listen, only for this machine. The lock is held.
func (a *app) serve() error {
	if a.site != nil {
		return nil
	}
	dist, err := fs.Sub(page, "dist")
	if err != nil {
		return err
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return err
	}
	s := &site{address: listener.Addr().String(), secret: rand.Text(), hookSecret: rand.Text()}
	routes := http.NewServeMux()
	routes.Handle("/", screens(dist))
	routes.HandleFunc("GET /page-of-a-run", a.page)
	routes.Handle(newWorkflowHandler(a))
	routes.Handle(factoryv1connect.NewSessionServiceHandler(sessionHandler{a}))
	routes.Handle(factoryv1connect.NewRunServiceHandler(runHandler{a}))
	all := http.NewServeMux()
	all.HandleFunc("POST /hook", a.forOurs(a.hook))
	all.HandleFunc("POST /open", a.forOurs(a.giveAddress))
	all.HandleFunc("POST /stop", a.forOurs(a.stopHere))
	all.Handle("/", s.onlyOurPage(routes))
	s.server = &http.Server{Handler: s.onlyThisMachine(all)}
	a.site = s
	a.work.Go(func() { _ = s.server.Serve(listener) })
	a.work.Go(a.watchFolders)
	return a.mark()
}

// screens gives the page for every address that is not a file: each screen has its own.
func screens(dist fs.FS) http.Handler {
	files := http.FileServerFS(dist)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; "+
			"img-src 'self' data:; font-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
		if _, err := fs.Stat(dist, strings.TrimPrefix(r.URL.Path, "/")); err != nil {
			http.ServeFileFS(w, r, dist, "index.html")
			return
		}
		files.ServeHTTP(w, r)
	})
}

// onlyThisMachine refuses a name of another site that leads to this machine.
func (s *site) onlyThisMachine(routes http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != s.address {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		routes.ServeHTTP(w, r)
	})
}

// onlyOurPage refuses other sites and other programs: only the browser that the skill opened has the secret.
func (s *site) onlyOurPage(routes http.Handler) http.Handler {
	sameOrigin := http.NewCrossOriginProtection().Handler(routes)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ticket := s.ticket.Load()
		if given := r.URL.Query().Get("ticket"); given != "" && ticket != nil && same(given, *ticket) &&
			s.ticket.CompareAndSwap(ticket, nil) {
			http.SetCookie(w, &http.Cookie{
				Name: s.cookie(), Value: s.secret, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode,
			})
			http.Redirect(w, r, "/", http.StatusSeeOther)
			return
		}
		cookie, err := r.Cookie(s.cookie())
		if err != nil || !same(cookie.Value, s.secret) {
			http.Error(w, "This page is opened by Claude Code: start the skill again.", http.StatusForbidden)
			return
		}
		w.Header().Set("Referrer-Policy", "no-referrer")
		sameOrigin.ServeHTTP(w, r)
	})
}

func same(given, secret string) bool {
	return subtle.ConstantTimeCompare([]byte(given), []byte(secret)) == 1
}

// openBrowser follows the BROWSER variable, like other programs, then the choice of the system.
func openBrowser(address string) error {
	if browser := os.Getenv("BROWSER"); browser != "" {
		return exec.Command(browser, address).Run()
	}
	switch runtime.GOOS {
	case "darwin":
		return exec.Command("open", address).Run()
	case "windows":
		return exec.Command("rundll32", "url.dll,FileProtocolHandler", address).Run()
	default:
		return exec.Command("xdg-open", address).Run()
	}
}
