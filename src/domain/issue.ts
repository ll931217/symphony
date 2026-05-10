export interface BlockerRef {
  readonly id: string | null;
  readonly identifier: string | null;
  readonly state: string | null;
}

export interface Issue {
  readonly id: string;
  readonly identifier: string;
  readonly title: string;
  readonly description: string | null;
  readonly priority: number | null;
  readonly state: string;
  readonly branch_name: string | null;
  readonly url: string | null;
  readonly labels: ReadonlyArray<string>;
  readonly blocked_by: ReadonlyArray<BlockerRef>;
  readonly created_at: Date | null;
  readonly updated_at: Date | null;
}
