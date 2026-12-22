//go:build windows

package main

import "os/exec"

func openTerminal(executable string, args []string) error {
	commandArgs := []string{"/c", "start", "", executable}
	commandArgs = append(commandArgs, args...)
	command := exec.Command("cmd", commandArgs...)
	return startTerminalCommand(command)
}
