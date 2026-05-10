import { describe, it, expect } from "vitest";
import { parse as parseYaml } from "yaml";

const FRONT_MATTER_DELIMITER = "---";

function parseWorkflowFile(raw: string, _path: string) {
  const trimmed = raw.trimStart();
  if (!trimmed.startsWith(FRONT_MATTER_DELIMITER)) {
    return { config: {}, promptTemplate: raw.trim() };
  }
  const firstClose = trimmed.indexOf(FRONT_MATTER_DELIMITER, FRONT_MATTER_DELIMITER.length);
  if (firstClose === -1) return { config: {}, promptTemplate: raw.trim() };

  const frontMatterStr = trimmed.slice(FRONT_MATTER_DELIMITER.length, firstClose).trim();
  const body = trimmed.slice(firstClose + FRONT_MATTER_DELIMITER.length).trim();
  if (frontMatterStr.length === 0) return { config: {}, promptTemplate: body };

  let parsed: unknown;
  try {
    parsed = parseYaml(frontMatterStr);
  } catch (e) {
    throw new Error(String(e));
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("front matter not a map");
  }

  return { config: parsed as Record<string, unknown>, promptTemplate: body };
}

describe("Workflow Loader", () => {
  describe("parseWorkflowFile", () => {
    it("parses YAML front matter and prompt body", () => {
      const input = `---
tracker:
  kind: linear
  api_key: $LINEAR_API_KEY
  project_slug: my-project
---

You are a coding agent.
`;
      const result = parseWorkflowFile(input, "test.md");
      expect(result.config.tracker).toEqual({
        kind: "linear",
        api_key: "$LINEAR_API_KEY",
        project_slug: "my-project",
      });
      expect(result.promptTemplate).toBe("You are a coding agent.");
    });

    it("returns empty config when no front matter", () => {
      const input = "Just a prompt template";
      const result = parseWorkflowFile(input, "test.md");
      expect(result.config).toEqual({});
      expect(result.promptTemplate).toBe("Just a prompt template");
    });

    it("returns empty config with empty front matter", () => {
      const input = "---\n---\nPrompt body";
      const result = parseWorkflowFile(input, "test.md");
      expect(result.config).toEqual({});
      expect(result.promptTemplate).toBe("Prompt body");
    });

    it("throws on non-map front matter", () => {
      const input = "---\n- array\n- items\n---\nPrompt";
      expect(() => parseWorkflowFile(input, "test.md")).toThrow();
    });

    it("trims prompt body", () => {
      const input = "---\nkey: value\n---\n\n  Hello World  \n";
      const result = parseWorkflowFile(input, "test.md");
      expect(result.promptTemplate).toBe("Hello World");
    });
  });
});
