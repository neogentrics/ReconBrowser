package main

// recon-tunnel: the private tunnel for Recon Browser.
//
// The browser starts this program and talks to it over its standard input and output:
//
//	in  (first line):  {"config":"<the text of the .conf file>","user":"...","password":"..."}
//	out (one per line): {"event":"ready","port":N,"coversEverything":true}
//	                    {"event":"state","state":"connecting"|"connected"|"lost","handshake":UNIX_SECONDS}
//	                    {"event":"error","message":"..."}     then the program ends
//
// The key is only ever read from that first line: it is not in a file or on the command line, so nothing on the
// computer can find it there. When the browser closes the line (it quit, or crashed), this program ends and the
// tunnel and proxy go with it. There is no way for a connection to leave except through the tunnel.

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"sync"
	"time"
)

const version = "1.0.0"

type request struct {
	Config   string `json:"config"`
	User     string `json:"user"`
	Password string `json:"password"`
	Command  string `json:"command"`
}

var outMu sync.Mutex

func emit(v map[string]any) {
	outMu.Lock()
	defer outMu.Unlock()
	line, _ := json.Marshal(v)
	fmt.Fprintln(os.Stdout, string(line))
}

func fail(message string) {
	emit(map[string]any{"event": "error", "message": message})
	os.Exit(1)
}

func main() {
	if len(os.Args) > 1 && os.Args[1] == "--version" {
		fmt.Println(version)
		return
	}
	reader := bufio.NewReaderSize(os.Stdin, 1<<20)
	line, err := reader.ReadBytes('\n')
	if err != nil && len(line) == 0 {
		fail("no settings were given")
	}
	var req request
	if err := json.Unmarshal(line, &req); err != nil {
		fail("the settings were not understood")
	}
	cfg, err := ParseConfig(req.Config)
	req.Config = ""
	if err != nil {
		fail(err.Error())
	}
	tunnel, err := StartTunnel(context.Background(), cfg)
	if err != nil {
		fail(err.Error())
	}
	proxy := &Proxy{Dialer: tunnel, User: req.User, Password: req.Password}
	port, err := proxy.Start()
	if err != nil {
		fail("the local proxy could not start")
	}
	emit(map[string]any{"event": "ready", "port": port, "coversEverything": cfg.CoversEverything()})

	go watch(tunnel)

	// The browser closing this line is the signal to stop.
	for {
		line, err := reader.ReadBytes('\n')
		if len(line) > 0 {
			var next request
			if json.Unmarshal(line, &next) == nil && next.Command == "stop" {
				break
			}
		}
		if err != nil {
			break
		}
	}
	proxy.Stop()
	tunnel.Close()
}

// watch says when the tunnel has an answer from the server and when it has lost it.
func watch(t *Tunnel) {
	last := ""
	for {
		at := t.LastHandshake()
		state := "connecting"
		switch {
		case at.IsZero():
			t.Wake()
		case time.Since(at) < 3*time.Minute:
			state = "connected"
		default:
			state = "lost"
			t.Wake()
		}
		if state != last {
			last = state
			emit(map[string]any{"event": "state", "state": state, "handshake": at.Unix()})
		}
		if state == "connected" {
			time.Sleep(5 * time.Second)
		} else {
			time.Sleep(time.Second)
		}
	}
}
