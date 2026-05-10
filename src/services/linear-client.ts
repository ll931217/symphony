import { Context, Effect, Layer } from "effect";
import type { Issue } from "../domain/issue.ts";
import { DEFAULTS } from "../domain/config.ts";
import { TrackerError } from "../domain/errors.ts";
import { ConfigResolver } from "./config-resolver.ts";

interface LinearIssueNode {
  id: string;
  identifier: string;
  title: string;
  description?: string | null;
  priority?: number | null;
  state?: { name: string } | null;
  branchName?: string | null;
  url?: string | null;
  labels?: { nodes: Array<{ name: string }> } | null;
  relations?: {
    nodes: Array<{
      type: string;
      relatedIssue: { id: string; identifier: string; state?: { name: string } | null } | null;
    }>;
  } | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: Array<{ message: string }>;
}

const ISSUE_FRAGMENT = `
fragment IssueFields on Issue {
  id identifier title description priority state { name }
  branchName url labels { nodes { name } } createdAt updatedAt
  relations { nodes { type relatedIssue { id identifier state { name } } } }
}`;

const CANDIDATE_QUERY = `
query($projectSlug: String!, $activeStates: [String!], $first: Int!, $after: String) {
  issues(filter: { project: { slugId: { eq: $projectSlug } }, state: { name: { in: $activeStates } } }
    first: $first after: $after orderBy: createdAt) {
    nodes { ...IssueFields }
    pageInfo { hasNextPage endCursor }
  }
}`;

const BY_IDS_QUERY = `
query($ids: [ID!]) {
  issues(filter: { id: { in: $ids } }) {
    nodes { id identifier title state { name } priority createdAt updatedAt
      labels { nodes { name } }
      relations { nodes { type relatedIssue { id identifier state { name } } } } }
  }
}`;

function normalizeIssue(node: LinearIssueNode): Issue {
  const blockedBy = (node.relations?.nodes ?? [])
    .filter((r) => r.type === "blocked_by" || r.type === "blocks")
    .filter((r) => r.relatedIssue != null)
    .map((r) => ({
      id: r.relatedIssue!.id,
      identifier: r.relatedIssue!.identifier,
      state: r.relatedIssue!.state?.name ?? null,
    }));

  return {
    id: node.id,
    identifier: node.identifier,
    title: node.title,
    description: node.description ?? null,
    priority: typeof node.priority === "number" ? node.priority : null,
    state: node.state?.name ?? "Unknown",
    branch_name: node.branchName ?? null,
    url: node.url ?? null,
    labels: (node.labels?.nodes ?? []).map((l) => l.name.toLowerCase()),
    blocked_by: blockedBy,
    created_at: node.createdAt ? new Date(node.createdAt) : null,
    updated_at: node.updatedAt ? new Date(node.updatedAt) : null,
  };
}

function graphqlRequest<T>(
  endpoint: string,
  apiKey: string,
  query: string,
  variables: Record<string, unknown>,
): Effect.Effect<T, TrackerError> {
  return Effect.tryPromise({
    try: async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), DEFAULTS.LINEAR_NETWORK_TIMEOUT_MS);
      try {
        const resp = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: apiKey },
          body: JSON.stringify({ query, variables }),
          signal: controller.signal,
        });
        if (!resp.ok)
          throw new TrackerError({ category: "linear_api_status", message: `HTTP ${resp.status}` });
        const json = (await resp.json()) as GraphQLResponse<T>;
        if (json.errors?.length)
          throw new TrackerError({
            category: "linear_graphql_errors",
            message: json.errors.map((e) => e.message).join("; "),
          });
        if (!json.data)
          throw new TrackerError({ category: "linear_unknown_payload", message: "no data" });
        return json.data;
      } finally {
        clearTimeout(timer);
      }
    },
    catch: (err: unknown) => {
      if (err instanceof TrackerError) return err;
      return new TrackerError({ category: "linear_api_request", message: String(err) });
    },
  });
}

export class LinearClient extends Context.Service<
  LinearClient,
  {
    readonly fetchCandidateIssues: () => Effect.Effect<ReadonlyArray<Issue>, TrackerError>;
    readonly fetchIssuesByStates: (
      states: ReadonlyArray<string>,
    ) => Effect.Effect<ReadonlyArray<Issue>, TrackerError>;
    readonly fetchIssueStatesByIds: (
      ids: ReadonlyArray<string>,
    ) => Effect.Effect<ReadonlyArray<Issue>, TrackerError>;
  }
>()("@symphony/LinearClient") {}

export const LinearClientLive = Layer.effect(
  LinearClient,
  Effect.gen(function* () {
    const resolver = yield* ConfigResolver;

    const getCfg = Effect.gen(function* () {
      const cfg = yield* resolver.config;
      return {
        endpoint: cfg.tracker.endpoint,
        apiKey: cfg.tracker.apiKey,
        projectSlug: cfg.tracker.projectSlug,
      };
    });

    const fetchCandidateIssues = () =>
      Effect.gen(function* () {
        const { endpoint, apiKey, projectSlug } = yield* getCfg;
        const cfg = yield* resolver.config;
        const allIssues: Issue[] = [];
        let after: string | null = null;

        while (true) {
          const data: any = yield* graphqlRequest<any>(
            endpoint,
            apiKey,
            CANDIDATE_QUERY + ISSUE_FRAGMENT,
            {
              projectSlug,
              activeStates: cfg.tracker.activeStates,
              first: DEFAULTS.LINEAR_PAGE_SIZE,
              after,
            },
          );
          const nodes: LinearIssueNode[] = data.issues?.nodes ?? [];
          for (const node of nodes) allIssues.push(normalizeIssue(node));
          const pageInfo: any = data.issues?.pageInfo;
          if (!pageInfo?.hasNextPage || !pageInfo?.endCursor) break;
          after = pageInfo.endCursor;
        }
        return allIssues;
      });

    const fetchIssuesByStates = (states: ReadonlyArray<string>) =>
      Effect.gen(function* () {
        if (states.length === 0) return [] as ReadonlyArray<Issue>;
        const { endpoint, apiKey, projectSlug } = yield* getCfg;

        const query = `
query($projectSlug: String!, $states: [String!], $first: Int!, $after: String) {
  issues(filter: { project: { slugId: { eq: $projectSlug } }, state: { name: { in: $states } } }
    first: $first after: $after) {
    nodes { id identifier title state { name } }
    pageInfo { hasNextPage endCursor }
  }
}`;

        const allIssues: Issue[] = [];
        let after: string | null = null;
        while (true) {
          const data: any = yield* graphqlRequest<any>(endpoint, apiKey, query, {
            projectSlug,
            states: [...states],
            first: DEFAULTS.LINEAR_PAGE_SIZE,
            after,
          });
          const nodes: any[] = data.issues?.nodes ?? [];
          for (const n of nodes)
            allIssues.push({
              id: n.id,
              identifier: n.identifier,
              title: n.title,
              description: null,
              priority: null,
              state: n.state?.name ?? "Unknown",
              branch_name: null,
              url: null,
              labels: [],
              blocked_by: [],
              created_at: null,
              updated_at: null,
            });
          const pageInfo: any = data.issues?.pageInfo;
          if (!pageInfo?.hasNextPage || !pageInfo?.endCursor) break;
          after = pageInfo.endCursor;
        }
        return allIssues;
      });

    const fetchIssueStatesByIds = (ids: ReadonlyArray<string>) =>
      Effect.gen(function* () {
        if (ids.length === 0) return [] as ReadonlyArray<Issue>;
        const { endpoint, apiKey } = yield* getCfg;
        const data = yield* graphqlRequest<any>(endpoint, apiKey, BY_IDS_QUERY, { ids: [...ids] });
        return (data.issues?.nodes ?? []).map(normalizeIssue) as Issue[];
      });

    return {
      fetchCandidateIssues,
      fetchIssuesByStates,
      fetchIssueStatesByIds,
    } as LinearClient["Service"];
  }),
);
