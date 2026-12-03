package handler

import (
	"net/http"
	"strconv"
)

// taskUsage returns per-task cost + context rollups for the Loop 工作台 cost
// page. One query, no external dependency: the numbers come from the run
// rows' ACP usage snapshots.
func (h *Handlers) taskUsage(w http.ResponseWriter, r *http.Request) {
	days, _ := strconv.Atoi(r.URL.Query().Get("days"))
	out, err := h.Run.TaskUsage(r.Context(), days)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, map[string]any{"tasks": out}, nil)
}
