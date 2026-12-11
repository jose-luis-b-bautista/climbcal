/**
 * Minimal stand-in for the Supabase JS client used in tests: a chainable query
 * builder that records filters and delegates the result to a resolver. It is
 * promise-like (`then`), which is what `await supabase.from(...).select('*')`
 * relies on.
 */
import type { Session } from '@supabase/supabase-js'

export type MockQueryOp = 'select' | 'insert' | 'update' | 'upsert' | 'delete'

export interface MockQueryContext {
  table: string
  /** Filters keyed by column; `in.<column>` for `.in()`, etc. */
  filters: Record<string, unknown>
  op: MockQueryOp
}

export interface MockResult {
  data: unknown
  error: { message: string; code?: string } | null
  /** Present for `head`/`count` queries, mirroring PostgREST. */
  count?: number
}

export type MockResolver = (context: MockQueryContext) => MockResult

export interface MockRpcContext {
  fn: string
  args: Record<string, unknown>
}

/** Answers `supabase.rpc(name, args)`; defaults to `{ data: null }`. */
export type MockRpcResolver = (context: MockRpcContext) => MockResult

export interface MockAuthContext {
  method: string
  args: unknown[]
}

/** Answers auth methods (`signInWithPassword`, `signUp`, `resetPasswordForEmail`, `updateUser`, `signOut`). */
export type MockAuthResolver = (context: MockAuthContext) => Promise<{ data?: unknown; error?: { message: string } | null }>

interface QueryBuilder {
  select: (columns?: string, options?: { head?: boolean; count?: string }) => QueryBuilder
  insert: (values: unknown) => QueryBuilder
  update: (values: unknown) => QueryBuilder
  upsert: (values: unknown, options?: unknown) => QueryBuilder
  delete: () => QueryBuilder
  eq: (column: string, value: unknown) => QueryBuilder
  neq: (column: string, value: unknown) => QueryBuilder
  in: (column: string, values: unknown) => QueryBuilder
  ilike: (column: string, pattern: string) => QueryBuilder
  not: (column: string, operator: string, value: unknown) => QueryBuilder
  or: (filter: string) => QueryBuilder
  gte: (column: string, value: unknown) => QueryBuilder
  lte: (column: string, value: unknown) => QueryBuilder
  order: (column: string, options?: unknown) => QueryBuilder
  limit: (count: number) => QueryBuilder
  single: () => Promise<MockResult>
  maybeSingle: () => Promise<MockResult>
  then: <TResult1 = MockResult, TResult2 = never>(
    onFulfilled?: ((value: MockResult) => TResult1 | PromiseLike<TResult1>) | null,
    onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ) => Promise<TResult1 | TResult2>
}

export interface MockSupabaseClient {
  auth: {
    getSession: () => Promise<{ data: { session: Session | null }; error: null }>
    onAuthStateChange: (callback: unknown) => { data: { subscription: { unsubscribe: () => void } } }
    signOut: () => Promise<{ error: null }>
    signInWithPassword: (credentials: { email: string; password: string }) => Promise<{ data: { session: Session | null; user: unknown } | null; error: { message: string } | null }>
    signUp: (credentials: { email: string; password: string; options?: { emailRedirectTo?: string } }) => Promise<{ data: { session: Session | null; user: unknown } | null; error: { message: string } | null }>
    resetPasswordForEmail: (email: string, options?: { redirectTo?: string }) => Promise<{ error: { message: string } | null }>
    updateUser: (updates: { password?: string }) => Promise<{ error: { message: string } | null }>
  }
  from: (table: string) => QueryBuilder
  rpc: (fn: string, args?: Record<string, unknown>) => Promise<MockResult>
  /** Recorded auth calls: [{ method, args }]. Handy for asserting a test triggered an email. */
  authCalls: MockAuthContext[]
}

export const TEST_USER_ID = '11111111-1111-1111-1111-111111111111'

/** A session shaped like the one Supabase returns for TEST_USER_ID. */
export function makeTestSession(): Session {
  return {
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: {
      id: TEST_USER_ID,
      email: 'luis@example.com',
      app_metadata: {},
      user_metadata: {},
      aud: 'authenticated',
      created_at: new Date().toISOString(),
    },
  } as Session
}

export function createSupabaseMock(
  resolver: MockResolver,
  /**
   * The session `getSession()` reports. A getter lets one mock serve several
   * tests - a share page is rendered for a signed-out visitor and for an owner
   * from the same module, so the value has to be readable per test.
   */
  session: Session | null | (() => Session | null) = makeTestSession(),
  rpcResolver: MockRpcResolver = () => ({ data: null, error: null }),
  authResolver: MockAuthResolver = () => Promise.resolve({ error: null }),
): MockSupabaseClient {
  const readSession = typeof session === 'function' ? session : () => session
  const authCalls: MockAuthContext[] = []
  const recordAuthCall = (method: string, args: unknown[]) => {
    authCalls.push({ method, args })
  }
  const buildQuery = (table: string): QueryBuilder => {
    const filters: Record<string, unknown> = {}
    let op: MockQueryOp = 'select'
    let selectOptions: { head?: boolean; count?: string } | undefined

    const context = (): MockQueryContext => ({ table, filters, op })

    /**
     * PostgREST with `head: true` returns no rows, just a count - the dashboard
     * stats rely on that, so the mock answers the same way.
     */
    const resolve = (): MockResult => {
      const result = resolver(context())
      if (selectOptions?.head && Array.isArray(result.data)) {
        return { data: null, count: result.data.length, error: result.error }
      }
      return result
    }

    const builder: QueryBuilder = {
      select: (_columns, options) => {
        selectOptions = options
        return builder
      },
      insert: (values) => {
        op = 'insert'
        filters.__values = values
        return builder
      },
      update: (values) => {
        op = 'update'
        filters.__values = values
        return builder
      },
      upsert: (values) => {
        op = 'upsert'
        filters.__values = values
        return builder
      },
      delete: () => {
        op = 'delete'
        return builder
      },
      eq: (column, value) => {
        filters[column] = value
        return builder
      },
      neq: (column, value) => {
        filters[`neq.${column}`] = value
        return builder
      },
      in: (column, values) => {
        filters[`in.${column}`] = values
        return builder
      },
      ilike: (column, pattern) => {
        filters[`ilike.${column}`] = pattern
        return builder
      },
      not: (column, operator, value) => {
        filters[`not.${column}`] = [operator, value]
        return builder
      },
      or: (filter) => {
        filters.__or = filter
        return builder
      },
      gte: (column, value) => {
        filters[`gte.${column}`] = value
        return builder
      },
      lte: (column, value) => {
        filters[`lte.${column}`] = value
        return builder
      },
      order: (column, options) => {
        filters.__order = [column, options]
        return builder
      },
      limit: (count) => {
        filters.__limit = count
        return builder
      },
      single: async () => resolve(),
      maybeSingle: async () => resolve(),
      then: (onFulfilled, onRejected) => Promise.resolve(resolve()).then(onFulfilled, onRejected),
    }

    return builder
  }

  return {
    auth: {
      getSession: async () => ({ data: { session: readSession() }, error: null }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => undefined } },
      }),
      signOut: async () => {
        recordAuthCall('signOut', [])
        return { error: null }
      },
      signInWithPassword: async (credentials: { email: string; password: string }) => {
        recordAuthCall('signInWithPassword', [credentials])
        const result = await authResolver({ method: 'signInWithPassword', args: [credentials] })
        return {
          data: (result?.data as { session: Session | null; user: unknown } | null | undefined) ?? { session: readSession(), user: readSession()?.user ?? null },
          error: result?.error ?? null,
        }
      },
      signUp: async (credentials: { email: string; password: string; options?: { emailRedirectTo?: string } }) => {
        recordAuthCall('signUp', [credentials])
        const result = await authResolver({ method: 'signUp', args: [credentials] })
        return {
          data: (result?.data as { session: Session | null; user: unknown } | null | undefined) ?? { session: readSession(), user: readSession()?.user ?? null },
          error: result?.error ?? null,
        }
      },
      resetPasswordForEmail: async (email: string, options?: { redirectTo?: string }) => {
        recordAuthCall('resetPasswordForEmail', [email, options])
        const result = await authResolver({ method: 'resetPasswordForEmail', args: [email, options] })
        return { error: result?.error ?? null }
      },
      updateUser: async (updates: { password?: string }) => {
        recordAuthCall('updateUser', [updates])
        const result = await authResolver({ method: 'updateUser', args: [updates] })
        return { error: result?.error ?? null }
      },
    },
    from: (table: string) => buildQuery(table),
    rpc: async (fn, args) => rpcResolver({ fn, args: args ?? {} }),
    authCalls,
  }
}
