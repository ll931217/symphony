import { Context, Effect, Layer } from "effect";
import { Liquid } from "liquidjs";
import type { Issue } from "../domain/issue.ts";
import { TemplateParseError, TemplateRenderError } from "../domain/errors.ts";
import { ConfigResolver } from "./config-resolver.ts";

export class PromptRenderer extends Context.Service<
  PromptRenderer,
  {
    readonly render: (
      issue: Issue,
      attempt: number | null,
    ) => Effect.Effect<string, TemplateParseError | TemplateRenderError>;
    readonly renderContinuation: (
      issue: Issue,
      turnNumber: number,
      maxTurns: number,
    ) => Effect.Effect<string>;
  }
>()("@symphony/PromptRenderer") {}

export const PromptRendererLive = Layer.effect(
  PromptRenderer,
  Effect.gen(function* () {
    const resolver = yield* ConfigResolver;

    const render = (
      issue: Issue,
      attempt: number | null,
    ): Effect.Effect<string, TemplateParseError | TemplateRenderError> =>
      Effect.gen(function* () {
        const cfg = yield* resolver.config;
        const template = cfg.promptTemplate || "You are working on an issue from Linear.";

        const engine = new Liquid({ strictVariables: true, strictFilters: true });
        const context = {
          issue: {
            id: issue.id,
            identifier: issue.identifier,
            title: issue.title,
            description: issue.description,
            priority: issue.priority,
            state: issue.state,
            branch_name: issue.branch_name,
            url: issue.url,
            labels: issue.labels,
            blocked_by: issue.blocked_by,
            created_at: issue.created_at?.toISOString() ?? null,
            updated_at: issue.updated_at?.toISOString() ?? null,
          },
          attempt,
        };

        return yield* Effect.try({
          try: () => engine.parseAndRenderSync(template, context),
          catch: (e: unknown) => {
            const msg = String(e);
            return msg.includes("variable") || msg.includes("filter")
              ? new TemplateRenderError({ reason: msg })
              : new TemplateParseError({ reason: msg });
          },
        });
      });

    const renderContinuation = (
      issue: Issue,
      turnNumber: number,
      maxTurns: number,
    ): Effect.Effect<string> =>
      Effect.succeed(
        [
          `Continuing work on ${issue.identifier}: ${issue.title}`,
          `Turn ${turnNumber} of ${maxTurns}.`,
          "Check what you have done so far and continue from where you left off.",
          `The issue is still in state "${issue.state}".`,
        ].join("\n\n"),
      );

    return { render, renderContinuation } as PromptRenderer["Service"];
  }),
);
