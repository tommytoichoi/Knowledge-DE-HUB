import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  redirect,
  lazyRouteComponent,
} from '@tanstack/react-router'
import {
  ROLE_HOME,
  type AuthContextValue,
  type Role,
} from '@/auth/auth-context'
import { AdminLayout } from '@/layouts/admin-layout'
import { UserLayout } from '@/layouts/user-layout'
import { AdminBooksPage } from '@/pages/admin/admin-books-page'
import { AdminHomePage } from '@/pages/admin/admin-home-page'
import { BookPage } from '@/pages/book-page'
import { NotFoundPage } from '@/pages/status-pages'
import { LoginPage } from '@/pages/login-page'
import { ShelfPage } from '@/pages/shelf-page'
import { UserHomePage } from '@/pages/user/user-home-page'

/*
 * Route map — every role stays in its own area
 *   Guest        /login, /, /books/:slug  sign in and published previews
 *   Guest/User   /                    shelf
 *                /books/:slug         reader
 *                /me/*                user area   (UserLayout)
 *   Admin only   /admin/*             admin area  (AdminLayout): monitoring, content, people
 *
 * Add a page to a role: create the page, add a child route under userRoute / adminRoute
 * below, then add a nav item in src/config/navigation.ts.
 */

interface RouterContext {
  auth: AuthContextValue
}

const optionalString = (v: unknown) =>
  typeof v === 'string' && v !== '' ? v : undefined

/**
 * Route guard: signed out → /login (and come back afterwards);
 * wrong role → that role's own home (an admin opening the shelf lands on /admin).
 */
function ensureRole(auth: AuthContextValue, href: string, role: Role): void {
  if (!auth.user) throw redirect({ to: '/login', search: { redirect: href } })
  if (auth.user.role !== role) throw redirect({ to: ROLE_HOME[auth.user.role] })
}

/** Public reader previews are available to guests; admins keep their own workspace. */
function ensureReader(auth: AuthContextValue): void {
  if (auth.user?.role === 'admin') throw redirect({ to: '/admin' })
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
  notFoundComponent: NotFoundPage,
})

// ── Guest ───────────────────────────────────────────────────────────────
const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: (s: Record<string, unknown>): { redirect?: string } => ({
    redirect: optionalString(s.redirect),
  }),
  component: LoginPage,
})

// ── Public previews: shelf/reader; private user area ─────────────────────────────────
const shelfRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: ({ context }) =>
    ensureReader(context.auth),
  validateSearch: (s: Record<string, unknown>): { book?: string } => ({
    book: optionalString(s.book),
  }),
  component: ShelfPage,
})

const bookRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/books/$bookSlug',
  beforeLoad: ({ context }) =>
    ensureReader(context.auth),
  validateSearch: (s: Record<string, unknown>): { chapter?: string } => ({
    chapter: optionalString(s.chapter),
  }),
  component: BookPage,
})

const userRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/me',
  beforeLoad: ({ context, location }) =>
    ensureRole(context.auth, location.href, 'user'),
  component: UserLayout,
})

const userHomeRoute = createRoute({
  getParentRoute: () => userRoute,
  path: '/',
  component: UserHomePage,
})

// ── Admin only ──────────────────────────────────────────────────────────
const adminRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin',
  beforeLoad: ({ context, location }) =>
    ensureRole(context.auth, location.href, 'admin'),
  component: AdminLayout,
})

const adminHomeRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/',
  component: AdminHomePage,
})

const adminBooksRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/books',
  component: AdminBooksPage,
})
const adminBookRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/books/$bookSlug',
  component: lazyRouteComponent(
    () => import('@/pages/admin/admin-book-page'),
    'AdminBookPage',
  ),
})
const adminInsightsRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/insights',
  component: lazyRouteComponent(
    () => import('@/pages/admin/admin-insights-page'),
    'AdminInsightsPage',
  ),
})

const routeTree = rootRoute.addChildren([
  shelfRoute,
  bookRoute,
  loginRoute,
  userRoute.addChildren([userHomeRoute]),
  adminRoute.addChildren([
    adminHomeRoute,
    adminBooksRoute,
    adminBookRoute,
    adminInsightsRoute,
  ]),
])

export const router = createRouter({
  routeTree,
  context: { auth: undefined! }, // provided by <RouterProvider context> in app.tsx
  scrollRestoration: true,
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
