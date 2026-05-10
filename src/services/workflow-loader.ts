import { Context, Effect, Layer } from "effect";
import { parse as parseYaml } from "yaml";
import type { WorkflowDefinition } from "../domain/workflow.ts";
import {
  MissingWorkflowFile,
  WorkflowParseError,
  WorkflowFrontMatterNotMap,
} from "../domain/errors.ts";

const FRONT_MATTER_DELIMITER = "---";

function parseWorkflowFile(raw: string, path: string): WorkflowDefinition {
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
    throw new WorkflowParseError({ path, reason: String(e) });
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new WorkflowFrontMatterNotMap({ path });
  }

  return { config: parsed as Record<string, unknown>, promptTemplate: body };
}

export class WorkflowLoader extends Context.Service<
  WorkflowLoader,
  {
    readonly filePath: string;
    readonly load: Effect.Effect<
      WorkflowDefinition,
      MissingWorkflowFile | WorkflowParseError | WorkflowFrontMatterNotMap
    >;
  }
>()("@symphony/WorkflowLoader") {}

export const WorkflowLoaderLive = (workflowPath: string) =>
  Layer.succeed(WorkflowLoader, {
    filePath: workflowPath,
    load: Effect.tryPromise({
      try: () => import("node:fs/promises").then((m) => m.readFile(workflowPath, "utf-8")),
      catch: () => new MissingWorkflowFile({ path: workflowPath }),
    }).pipe(Effect.map((raw) => parseWorkflowFile(raw, workflowPath))),
  } as WorkflowLoader["Service"]);
