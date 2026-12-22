//go:build linux || darwin

package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
)

type terminalCandidate struct {
	name   string
	prefix []string
}

func openTerminal(executable string, args []string) error {
	if runtime.GOOS == "darwin" {
		return openMacTerminal(executable, args)
	}
	return openLinuxTerminal(executable, args)
}

func openMacTerminal(executable string, args []string) error {
	commandLine := macTerminalCommand(executable, args)
	script := `tell application "Terminal" to do script ` + appleScriptString(commandLine)
	command := exec.Command("osascript", "-e", script)
	command.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	return startTerminalCommand(command)
}

func macTerminalCommand(executable string, args []string) string {
	return terminalChildEnv + "=1 " + shellCommand(executable, args)
}

func openLinuxTerminal(executable string, args []string) error {
	candidates := linuxTerminalCandidates()
	var lastErr error
	for _, candidate := range candidates {
		path, err := exec.LookPath(candidate.name)
		if err != nil {
			continue
		}
		commandArgs := append([]string{}, candidate.prefix...)
		commandArgs = append(commandArgs, executable)
		commandArgs = append(commandArgs, args...)
		command := exec.Command(path, commandArgs...)
		command.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
		if err := startTerminalCommand(command); err == nil {
			return nil
		} else {
			lastErr = err
		}
	}
	if lastErr != nil {
		return fmt.Errorf("не удалось запустить терминал: %w", lastErr)
	}
	return fmt.Errorf("не найден подходящий терминал; запустите сервер из существующего терминала")
}

func linuxTerminalCandidates() []terminalCandidate {
	candidates := make([]terminalCandidate, 0, 9)
	if name := configuredTerminal(); name != "" {
		candidates = append(candidates, terminalCandidateFor(name))
	}
	for _, name := range []string{
		"xdg-terminal-exec",
		"gnome-terminal",
		"kgx",
		"alacritty",
		"konsole",
		"xfce4-terminal",
		"xterm",
	} {
		candidates = append(candidates, terminalCandidateFor(name))
	}
	return candidates
}

func configuredTerminal() string {
	desktop := strings.ToLower(os.Getenv("XDG_CURRENT_DESKTOP") + " " + os.Getenv("DESKTOP_SESSION"))
	if !strings.Contains(desktop, "kde") && !strings.Contains(desktop, "plasma") {
		return ""
	}
	configHome := os.Getenv("XDG_CONFIG_HOME")
	if configHome == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return ""
		}
		configHome = filepath.Join(home, ".config")
	}
	content, err := os.ReadFile(filepath.Join(configHome, "kdeglobals"))
	if err != nil {
		return ""
	}
	for _, line := range strings.Split(string(content), "\n") {
		key, value, ok := strings.Cut(line, "=")
		if ok && strings.TrimSpace(key) == "TerminalApplication" {
			return strings.TrimSpace(value)
		}
	}
	return ""
}

func terminalCandidateFor(name string) terminalCandidate {
	candidate := terminalCandidate{name: name, prefix: []string{"--"}}
	switch filepath.Base(name) {
	case "xdg-terminal-exec":
		candidate.prefix = nil
	case "alacritty", "konsole", "xterm":
		candidate.prefix = []string{"-e"}
	case "xfce4-terminal":
		candidate.prefix = []string{"-x"}
	}
	return candidate
}

func shellCommand(executable string, args []string) string {
	parts := make([]string, 0, len(args)+1)
	parts = append(parts, shellQuote(executable))
	for _, arg := range args {
		parts = append(parts, shellQuote(arg))
	}
	return strings.Join(parts, " ")
}

func shellQuote(value string) string {
	return "'" + strings.ReplaceAll(value, "'", "'\"'\"'") + "'"
}

func appleScriptString(value string) string {
	value = strings.ReplaceAll(value, `\`, `\\`)
	value = strings.ReplaceAll(value, `"`, `\"`)
	return `"` + value + `"`
}
