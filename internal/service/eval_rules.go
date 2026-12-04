package service

// Deterministic rule checks — the only part of evaluation that is not a
// judgement call.
//
// A rubric point that says "the artifact must mention the failing test name"
// does not need an LLM: it needs a substring test. Leaving such points to a
// judge is how eval suites drift into measuring the judge instead of the
// workflow. The grammar is deliberately tiny and closed: every check is a pure
// function of the artifact string, so the same suite version always yields the
// same verdict.
//
//	rule:nonempty           artifact is not blank
//	rule:contains=<text>    artifact contains <text>
//	rule:absent=<text>     artifact does not contain <text>
//	rule:regex=<pattern>    artifact matches regexp (RE2)
//
// check_ref must parse at point-creation time: an unparseable rule is a
// rubric bug, and finding it during a training round is too late.

import (
	"fmt"
	"regexp"
	"strings"
)

type ruleSpec struct {
	name string
	arg  string
	re   *regexp.Regexp
}

func parseRuleRef(ref string) (ruleSpec, error) {
	raw := strings.TrimSpace(ref)
	if !strings.HasPrefix(raw, "rule:") {
		return ruleSpec{}, fmt.Errorf(`check_ref must start with "rule:" (got %q)`, ref)
	}
	body := strings.TrimSpace(strings.TrimPrefix(raw, "rule:"))
	name, arg, hasArg := strings.Cut(body, "=")
	name = strings.TrimSpace(name)
	arg = strings.TrimSpace(arg)
	switch name {
	case "nonempty":
		if hasArg {
			return ruleSpec{}, fmt.Errorf("rule:nonempty takes no argument")
		}
		return ruleSpec{name: name}, nil
	case "contains", "absent":
		if !hasArg || arg == "" {
			return ruleSpec{}, fmt.Errorf("rule:%s requires =<text>", name)
		}
		return ruleSpec{name: name, arg: arg}, nil
	case "regex":
		if !hasArg || arg == "" {
			return ruleSpec{}, fmt.Errorf("rule:regex requires =<pattern>")
		}
		re, err := regexp.Compile(arg)
		if err != nil {
			return ruleSpec{}, fmt.Errorf("rule:regex pattern %q: %w", arg, err)
		}
		return ruleSpec{name: name, arg: arg, re: re}, nil
	default:
		return ruleSpec{}, fmt.Errorf(`unknown rule %q (nonempty|contains|absent|regex)`, name)
	}
}

// CheckRefProblem returns a non-empty message when a point's check_ref cannot
// serve its check_kind. Called on write so a broken rubric never reaches a run.
func CheckRefProblem(checkKind, ref string) string {
	switch checkKind {
	case CheckRule, CheckBoth, "":
		if _, err := parseRuleRef(ref); err != nil {
			return err.Error()
		}
	}
	return ""
}

func (r ruleSpec) evaluate(artifact string) (bool, string) {
	switch r.name {
	case "nonempty":
		return strings.TrimSpace(artifact) != "", "artifact blank"
	case "contains":
		return strings.Contains(artifact, r.arg), fmt.Sprintf("missing %q", r.arg)
	case "absent":
		return !strings.Contains(artifact, r.arg), fmt.Sprintf("found forbidden %q", r.arg)
	case "regex":
		return r.re.MatchString(artifact), fmt.Sprintf("no match for /%s/", r.arg)
	}
	return false, "unknown rule"
}

// ruleResults evaluates every rule/both point against one artifact. A point
// whose rule cannot be parsed is simply absent from the map, which
// MergeVerdicts turns into "unknown" — fail-closed, never a silent pass.
func ruleResults(points []EvalPoint, artifact string) map[string]bool {
	out := map[string]bool{}
	for _, p := range points {
		if p.CheckKind != CheckRule && p.CheckKind != CheckBoth && p.CheckKind != "" {
			continue
		}
		spec, err := parseRuleRef(p.CheckRef)
		if err != nil {
			continue
		}
		pass, _ := spec.evaluate(artifact)
		out[p.ID] = pass
	}
	return out
}

// mergedVerdicts applies the platform's rule results on top of the judge's
// opinion and returns per-point verdicts. Rules win: a judge that says "looks
// fine" cannot overrule "the failing test name is absent from the artifact".
func mergedVerdicts(points []EvalPoint, artifact string, judged []PointVerdict) []PointVerdict {
	return MergeVerdicts(points, ruleResults(points, artifact), judged)
}
