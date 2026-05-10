import { Schema } from "effect";

export class MissingWorkflowFile extends Schema.TaggedErrorClass<MissingWorkflowFile>()(
  "MissingWorkflowFile",
  { path: Schema.String },
) {}

export class WorkflowParseError extends Schema.TaggedErrorClass<WorkflowParseError>()(
  "WorkflowParseError",
  { path: Schema.String, reason: Schema.String },
) {}

export class WorkflowFrontMatterNotMap extends Schema.TaggedErrorClass<WorkflowFrontMatterNotMap>()(
  "WorkflowFrontMatterNotMap",
  { path: Schema.String },
) {}

export class TemplateParseError extends Schema.TaggedErrorClass<TemplateParseError>()(
  "TemplateParseError",
  { reason: Schema.String },
) {}

export class TemplateRenderError extends Schema.TaggedErrorClass<TemplateRenderError>()(
  "TemplateRenderError",
  { reason: Schema.String },
) {}

export class DispatchValidationError extends Schema.TaggedErrorClass<DispatchValidationError>()(
  "DispatchValidationError",
  { reasons: Schema.Array(Schema.String) },
) {}

export class WorkspaceError extends Schema.TaggedErrorClass<WorkspaceError>()("WorkspaceError", {
  message: Schema.String,
  cause: Schema.optional(Schema.String),
}) {}

export class HookError extends Schema.TaggedErrorClass<HookError>()("HookError", {
  hook: Schema.String,
  message: Schema.String,
}) {}

export class HookTimeout extends Schema.TaggedErrorClass<HookTimeout>()("HookTimeout", {
  hook: Schema.String,
  timeoutMs: Schema.Number,
}) {}

export class TrackerError extends Schema.TaggedErrorClass<TrackerError>()("TrackerError", {
  category: Schema.String,
  message: Schema.String,
}) {}

export class AgentError extends Schema.TaggedErrorClass<AgentError>()("AgentError", {
  category: Schema.String,
  message: Schema.String,
}) {}
