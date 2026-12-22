package main

import (
	"bufio"
	"io"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"sync"
)

const (
	terminalChildEnv = "VPR4_TERMINAL_CHILD"
	noTerminalEnv    = "VPR4_NO_TERMINAL"
)

type runState struct {
	monitor   *enterMonitor
	waitClose bool
}

type enterMonitor struct {
	enter chan struct{}
	done  chan struct{}
	once  sync.Once
}

func newEnterMonitor() *enterMonitor {
	return &enterMonitor{
		enter: make(chan struct{}, 1),
		done:  make(chan struct{}),
	}
}

func (monitor *enterMonitor) start() {
	monitor.once.Do(func() {
		go func() {
			defer close(monitor.done)
			reader := bufio.NewReader(os.Stdin)
			for {
				if _, err := reader.ReadString('\n'); err != nil {
					return
				}
				select {
				case monitor.enter <- struct{}{}:
				default:
				}
			}
		}()
	})
}

func (monitor *enterMonitor) wait() {
	monitor.start()
	select {
	case <-monitor.enter:
	case <-monitor.done:
	}
}

func shouldOpenTerminal() bool {
	if isTerminalChild() || os.Getenv(noTerminalEnv) != "" || hasConsole() || !hasGraphicalSession() {
		return false
	}
	return true
}

func isTerminalChild() bool {
	return os.Getenv(terminalChildEnv) == "1"
}

func hasGraphicalSession() bool {
	if os.Getenv("CI") != "" {
		return false
	}
	switch runtime.GOOS {
	case "darwin", "windows":
		return true
	default:
		return os.Getenv("DISPLAY") != "" || os.Getenv("WAYLAND_DISPLAY") != ""
	}
}

func terminalEnvironment() []string {
	environment := os.Environ()
	for index, value := range environment {
		if strings.HasPrefix(value, terminalChildEnv+"=") {
			environment[index] = terminalChildEnv + "=1"
			return environment
		}
	}
	return append(environment, terminalChildEnv+"=1")
}

func startTerminalCommand(command *exec.Cmd) error {
	command.Env = terminalEnvironment()
	command.Stdin = os.Stdin
	command.Stdout = io.Discard
	command.Stderr = io.Discard
	if err := command.Start(); err != nil {
		return err
	}
	_ = command.Process.Release()
	return nil
}
