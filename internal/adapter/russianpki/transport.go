// Package russianpki supplies the verified Russian root to clients that require it.
package russianpki

import (
	"crypto/tls"
	"crypto/x509"
	_ "embed"
	"errors"
	"net/http"
)

//go:embed russian_trusted_root_ca.pem
var rootPEM []byte

func NewTransport() (*http.Transport, error) {
	roots, err := x509.SystemCertPool()
	if err != nil {
		return nil, errors.New("cannot load system certificate roots")
	}
	if !roots.AppendCertsFromPEM(rootPEM) {
		return nil, errors.New("cannot load bundled Russian certificate root")
	}
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.TLSClientConfig = &tls.Config{RootCAs: roots, MinVersion: tls.VersionTLS12}
	return transport, nil
}
