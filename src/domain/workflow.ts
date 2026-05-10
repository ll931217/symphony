export interface WorkflowDefinition {
  readonly config: Record<string, unknown>;
  readonly promptTemplate: string;
}
