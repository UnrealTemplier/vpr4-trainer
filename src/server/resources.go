package main

import (
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
)

//go:embed all:web
var embeddedResources embed.FS

func newEmbeddedStaticHandler() (http.Handler, error) {
	resources, err := fs.Sub(embeddedResources, "web")
	if err != nil {
		return nil, fmt.Errorf("не удалось открыть встроенные ресурсы: %w", err)
	}

	indexInfo, err := fs.Stat(resources, "index.html")
	if err != nil {
		return nil, fmt.Errorf("встроенный файл index.html не найден: %w", err)
	}
	if indexInfo.IsDir() {
		return nil, errors.New("встроенный ресурс index.html является каталогом")
	}

	return newStaticHandler(http.FileServer(http.FS(resources))), nil
}
