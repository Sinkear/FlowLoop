package main

import (
	"fmt"

	"github.com/Sinkear/workloop/internal/paths"
)

// pathsCmd prints the resolved machine-side layout. The daemon has the same
// command (`workloop-daemon paths`) so operators can compare the host and the
// machine side of the link; both honor WORKLOOP_HOME.
func pathsCmd() {
	fmt.Println(paths.Current().JSON())
}
