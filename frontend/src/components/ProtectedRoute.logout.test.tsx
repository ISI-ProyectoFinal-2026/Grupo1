import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import GuestOnlyRoute from '@/components/GuestOnlyRoute'
import ProtectedRoute from '@/components/ProtectedRoute'
import MainLayout from '@/layouts/MainLayout'
import * as authService from '@/services/auth.service'
import * as notificationsService from '@/services/notifications.service'
import { useAuthStore } from '@/stores/auth.store'
import { createQueryWrapper } from '@/test/query-wrapper'
import type { AuthUser } from '@/types/auth'

vi.mock('@/services/notifications.service')
vi.mock('@/services/auth.service')

const usuario: AuthUser = {
  id: 7,
  email: 'franco@patitas.test',
  fullName: 'Franco',
  phone: null,
  role: 'usuario_regular',
  emailVerifiedAt: '2026-01-01T00:00:00.000Z',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

// Data router, como en src/router.tsx: con MemoryRouter el problema no aparece.
function renderSecurity() {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: <MainLayout />,
        children: [
          { element: <GuestOnlyRoute />, children: [{ path: 'login', element: <p>pagina login</p> }] },
          {
            element: <ProtectedRoute />,
            children: [
              { index: true, element: <p>inicio</p> },
              { path: 'account/security', element: <p>pagina seguridad</p> },
            ],
          },
        ],
      },
    ],
    { initialEntries: ['/account/security'] }
  )
  const { Wrapper } = createQueryWrapper()
  render(
    <Wrapper>
      <RouterProvider router={router} />
    </Wrapper>
  )
  return router
}

describe('logout desde una ruta protegida', () => {
  beforeEach(() => {
    vi.mocked(notificationsService.listNotifications).mockResolvedValue({ items: [], nextCursor: null })
    vi.mocked(notificationsService.getUnreadNotificationsCount).mockResolvedValue(0)
    vi.mocked(authService.getMe).mockResolvedValue(usuario)
    vi.mocked(authService.logout).mockResolvedValue(undefined)
    useAuthStore.setState({ token: 'tok', user: usuario })
  })

  afterEach(() => {
    useAuthStore.setState({ token: null, user: null })
  })

  it('no deja un destino de retorno apuntando a la ruta protegida', async () => {
    const router = renderSecurity()
    expect(await screen.findByText('pagina seguridad')).toBeInTheDocument()

    await userEvent.setup().click(screen.getAllByRole('button', { name: 'Cerrar sesión' })[0])

    expect(await screen.findByText('pagina login')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
    expect(router.state.location.state).toBeNull()
  })
})
