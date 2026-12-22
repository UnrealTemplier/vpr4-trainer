//go:build !linux && !darwin && !windows

package main

import "fmt"

func openTerminal(_ string, _ []string) error {
	return fmt.Errorf("автоматическое открытие терминала не поддерживается для этой операционной системы")
}
