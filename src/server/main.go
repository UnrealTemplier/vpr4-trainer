package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"
)

const (
	defaultAddress    = "127.0.0.1:8765"
	shutdownTimeout   = 5 * time.Second
	readHeaderTimeout = 5 * time.Second
	localServerHeader = "X-Vpr4-Server"
	localServerValue  = "local"
)

func main() {
	if shouldOpenTerminal() {
		executable, err := os.Executable()
		if err != nil {
			fmt.Fprintf(os.Stderr, "Не удалось определить путь к исполняемому файлу: %v\n", err)
			os.Exit(1)
		}
		if err := openTerminal(executable, os.Args[1:]); err != nil {
			fmt.Fprintf(os.Stderr, "Не удалось открыть отдельный терминал: %v\n", err)
			fmt.Fprintln(os.Stderr, "Запустите сервер из существующего терминала.")
			os.Exit(1)
		}
		return
	}

	state := &runState{monitor: newEnterMonitor(), waitClose: isTerminalChild()}
	status := runWithState(os.Args[1:], state)
	if status != 0 && state.waitClose {
		fmt.Fprintln(os.Stderr, "Нажмите Enter, чтобы закрыть окно.")
		state.monitor.wait()
	}
	os.Exit(status)
}

func run(args []string) int {
	state := &runState{monitor: newEnterMonitor(), waitClose: isTerminalChild()}
	return runWithState(args, state)
}

func runWithState(args []string, state *runState) int {
	if state == nil {
		state = &runState{monitor: newEnterMonitor()}
	}
	if state.monitor == nil {
		state.monitor = newEnterMonitor()
	}

	flags := flag.NewFlagSet("server", flag.ContinueOnError)
	flags.SetOutput(os.Stderr)
	address := flags.String("addr", defaultAddress, "Адрес и порт для локального подключения")
	root := flags.String("dir", "", "Каталог со статической версией; по умолчанию используются встроенные ресурсы")
	buildScript := flags.String("build", "", "Скрипт статической сборки; выполняется перед запуском сервера")
	open := flags.Bool("open", true, "Открыть адрес в браузере после запуска; отключить через -open=false")
	waitEnter := flags.Bool("wait-enter", true, "Завершить сервер после нажатия Enter; отключить через -wait-enter=false")
	flags.Usage = func() {
		fmt.Fprintf(flags.Output(), "Использование: %s [параметры]\n", filepath.Base(os.Args[0]))
		flags.PrintDefaults()
	}
	if err := flags.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}
	if *waitEnter {
		state.waitClose = true
	}
	if flags.NArg() != 0 {
		fmt.Fprintln(os.Stderr, "Лишние аргументы. Используйте только параметры -addr, -dir, -build, -open и -wait-enter.")
		return 2
	}

	if *buildScript != "" {
		if err := runBuildScript(*buildScript); err != nil {
			fmt.Fprintf(os.Stderr, "Не удалось собрать статическую версию приложения: %v\n", err)
			return 1
		}
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	signalCtx, stopSignals := signal.NotifyContext(ctx, terminationSignals...)
	defer stopSignals()

	var handler http.Handler
	if *root == "" {
		embeddedHandler, err := newEmbeddedStaticHandler()
		if err != nil {
			fmt.Fprintf(os.Stderr, "Не удалось использовать встроенные ресурсы приложения: %v\n", err)
			fmt.Fprintln(os.Stderr, "Пересоберите исполняемый файл скриптом сборки сервера.")
			return 1
		}
		handler = embeddedHandler
	} else {
		rootPath, err := filepath.Abs(*root)
		if err != nil {
			fmt.Fprintf(os.Stderr, "Не удалось определить каталог приложения: %v\n", err)
			return 1
		}
		indexPath := filepath.Join(rootPath, "index.html")
		indexInfo, err := os.Stat(indexPath)
		if err != nil || indexInfo.IsDir() {
			fmt.Fprintf(os.Stderr, "Не найден файл %s. Сначала соберите статическую версию приложения.\n", indexPath)
			return 1
		}
		handler = newStaticHandler(http.FileServer(http.Dir(rootPath)))
	}

	listener, err := net.Listen("tcp", *address)
	if err != nil {
		printListenError(*address, err)
		return 1
	}

	server := &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: readHeaderTimeout,
		IdleTimeout:       time.Minute,
	}
	serveDone := make(chan error, 1)
	go func() {
		serveDone <- server.Serve(listener)
	}()

	url := localURL(listener.Addr().String())
	fmt.Printf("Локальный сервер запущен: %s\n", url)
	if *open {
		openBrowser(url)
	}

	var enter <-chan struct{}
	if *waitEnter {
		state.monitor.start()
		enter = state.monitor.enter
		fmt.Println("Нажмите Enter, чтобы завершить сервер.")
	} else {
		fmt.Println("Для завершения нажмите Ctrl+C.")
	}

	stop := func() int {
		fmt.Println("Завершаю сервер и закрываю соединение с портом.")
		cancel()
		if err := shutdownServer(server, listener, serveDone); err != nil {
			fmt.Fprintf(os.Stderr, "Не удалось корректно завершить сервер: %v\n", err)
			return 1
		}
		return 0
	}

	select {
	case <-signalCtx.Done():
		return stop()
	case <-enter:
		return stop()
	case err := <-serveDone:
		_ = listener.Close()
		if errors.Is(err, http.ErrServerClosed) {
			return 0
		}
		_ = server.Close()
		fmt.Fprintf(os.Stderr, "Локальный сервер остановился с ошибкой: %v\n", err)
		return 1
	}
}

func newStaticHandler(files http.Handler) http.Handler {
	return http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		writer.Header().Set(localServerHeader, localServerValue)
		// FileServer обычно перенаправляет /index.html на /. Для локальной
		// проверки и прямого открытия файла нужен ответ с кодом 200.
		if request.URL.Path == "/index.html" {
			cloned := request.Clone(request.Context())
			urlCopy := *request.URL
			cloned.URL = &urlCopy
			cloned.URL.Path = "/"
			cloned.RequestURI = cloned.URL.RequestURI()
			files.ServeHTTP(writer, cloned)
			return
		}
		files.ServeHTTP(writer, request)
	})
}

func shutdownServer(server *http.Server, listener net.Listener, serveDone <-chan error) error {
	ctx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer cancel()

	shutdownErr := server.Shutdown(ctx)
	if shutdownErr != nil {
		// Если активные соединения не завершились за отведённое время,
		// принудительно закрываем их, чтобы процесс не завис и порт освободился.
		_ = server.Close()
	}
	serveErr := <-serveDone
	_ = listener.Close()

	if shutdownErr != nil {
		return shutdownErr
	}
	if serveErr != nil && !errors.Is(serveErr, http.ErrServerClosed) {
		return serveErr
	}
	return nil
}

func printListenError(address string, err error) {
	port := address
	if _, splitPort, splitErr := net.SplitHostPort(address); splitErr == nil {
		port = splitPort
	}
	if isAddressInUse(err) {
		fmt.Fprintf(os.Stderr, "Порт %s уже занят другим процессом. Завершите программу, которая занимает порт, или укажите свободный порт через параметр -addr.\n", port)
		return
	}
	fmt.Fprintf(os.Stderr, "Не удалось запустить сервер на адресе %s: %v\n", address, err)
}

func isAddressInUse(err error) bool {
	if errors.Is(err, syscall.EADDRINUSE) {
		return true
	}
	message := strings.ToLower(err.Error())
	return strings.Contains(message, "address already in use") ||
		strings.Contains(message, "only one usage")
}

func localURL(address string) string {
	host, port, err := net.SplitHostPort(address)
	if err != nil {
		return "http://" + address + "/"
	}
	if host == "" || host == "0.0.0.0" || host == "::" {
		host = "127.0.0.1"
	}
	return "http://" + net.JoinHostPort(host, port) + "/"
}

func runBuildScript(path string) error {
	var command *exec.Cmd
	if runtime.GOOS == "windows" {
		command = exec.Command("cmd", "/c", "call", path)
	} else {
		command = exec.Command("bash", path)
	}
	command.Stdout = os.Stdout
	command.Stderr = os.Stderr
	return command.Run()
}

func openBrowser(url string) {
	var command *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		command = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	case "darwin":
		command = exec.Command("open", url)
	default:
		command = exec.Command("xdg-open", url)
	}
	command.Stdout = io.Discard
	command.Stderr = io.Discard
	if err := command.Start(); err != nil {
		fmt.Fprintf(os.Stderr, "Не удалось открыть браузер автоматически. Откройте адрес вручную: %s\n", url)
		return
	}
	go func() {
		_ = command.Wait()
	}()
}
