import { describe, it, expect } from "vitest";
import { Liquid } from "liquidjs";

describe("Prompt Renderer", () => {
  const engine = new Liquid({ strictVariables: true, strictFilters: true });

  it("renders issue variables", () => {
    const template = "Working on {{ issue.identifier }}: {{ issue.title }}";
    const context = {
      issue: { id: "1", identifier: "ABC-123", title: "Fix bug", state: "Todo" },
      attempt: null,
    };
    const result = engine.parseAndRenderSync(template, context);
    expect(result).toBe("Working on ABC-123: Fix bug");
  });

  it("renders attempt when provided", () => {
    const template = "{% if attempt %}Retry attempt {{ attempt }}{% else %}First run{% endif %}";
    expect(engine.parseAndRenderSync(template, { issue: {}, attempt: null })).toBe("First run");
    expect(engine.parseAndRenderSync(template, { issue: {}, attempt: 2 })).toBe("Retry attempt 2");
  });

  it("fails on unknown variables", () => {
    const template = "{{ unknown_var }}";
    expect(() => engine.parseAndRenderSync(template, {})).toThrow();
  });

  it("renders labels array", () => {
    const template = "{% for label in issue.labels %}{{ label }},{% endfor %}";
    const result = engine.parseAndRenderSync(template, { issue: { labels: ["bug", "urgent"] } });
    expect(result).toBe("bug,urgent,");
  });

  it("renders blocked_by", () => {
    const template = "{% for b in issue.blocked_by %}{{ b.identifier }}{% endfor %}";
    const result = engine.parseAndRenderSync(template, {
      issue: { blocked_by: [{ id: "2", identifier: "DEF-456", state: "In Progress" }] },
    });
    expect(result).toBe("DEF-456");
  });
});
