import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createQueryWrapper } from '@/test/query-wrapper'
import { reportDetailQueryKey } from '@/hooks/useReportDetailQuery'
import { useAuthStore } from '@/stores/auth.store'
import * as reportsService from '@/services/reports.service'
import { getPresignedUrl, uploadToR2 } from '@/services/uploads.service'
import ReportDetailPage from '@/pages/reports/ReportDetailPage'
import { PIN_COLORS } from '@/components/reports/reportPinIcon'
import type { MatchDTO, ReportDTO } from '@/types/report.types'
import type { AuthUser } from '@/types/auth'

vi.mock('@/services/reports.service')
vi.mock('@/services/chats.service')
// jsdom no decodifica imágenes: se prueba en prepare-image.test.ts y en el E2E F17
vi.mock('@/lib/prepare-image', () => ({ prepareImage: vi.fn(async (file: File) => file) }))

vi.mock('@/services/uploads.service', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/services/uploads.service')>()
  return { ...original, getPresignedUrl: vi.fn(), uploadToR2: vi.fn() }
})
vi.mock('react-leaflet', () => import('@/test/react-leaflet-mock'))

// publicidad (#30): sin anuncios ni comercios cercanos salvo que el test los pida
vi.mock('@/services/ads.service', () => ({
  getAdFor: vi.fn().mockResolvedValue(null),
  getNearbyBusinesses: vi.fn().mockResolvedValue([]),
  recordAdEvent: vi.fn().mockResolvedValue(undefined),
  flagAd: vi.fn().mockResolvedValue(undefined),
}))

const DUENO_ID = 7

function usuario(id: number): AuthUser {
  return {
    id,
    email: `usuario${id}@patitas.test`,
    fullName: null,
    phone: null,
    role: 'usuario_regular',
    emailVerifiedAt: '2026-09-01T10:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

function reporte(overrides: Partial<ReportDTO> = {}): ReportDTO {
  return {
    id: 5,
    userId: DUENO_ID,
    petId: null,
    reportType: 'lost',
    status: 'published',
    title: 'Perra perdida en Caballito',
    description: null,
    imageUrl: null,
    extraImageUrls: [],
    customFlyerUrl: null,
    showPhoneOnFlyer: false,
    eventDate: null,
    locationAddress: 'Caballito, CABA',
    location: null,
    tag: { label: 'PERDIDO', color: '#EF4444' },
    createdAt: '2026-09-19T10:00:00.000Z',
    updatedAt: '2026-09-19T10:00:00.000Z',
    publishedAt: '2026-09-19T10:05:00.000Z',
    ...overrides,
  }
}

function coincidencia(overrides: Partial<MatchDTO> = {}): MatchDTO {
  return {
    matchId: 9,
    reportId: 21,
    title: 'Perra encontrada en Caballito',
    imageUrl: null,
    reportType: 'found',
    similarityScore: 0.91,
    status: 'pending',
    createdAt: '2026-09-20T10:00:00.000Z',
    ...overrides,
  }
}

function renderPage() {
  const { Wrapper } = createQueryWrapper()
  return render(
    <Wrapper>
      <MemoryRouter initialEntries={['/reports/5']}>
        <Routes>
          <Route path='/reports/:id' element={<ReportDetailPage />} />
        </Routes>
      </MemoryRouter>
    </Wrapper>
  )
}

describe('ReportDetailPage estado', () => {
  afterEach(() => {
    useAuthStore.setState({ token: null, user: null })
  })

  it('muestra el estado en castellano, no el valor crudo de la API', async () => {
    vi.mocked(reportsService.getReport).mockResolvedValue(reporte({ status: 'published' }))
    vi.mocked(reportsService.getMatches).mockResolvedValue([])
    useAuthStore.setState({ token: 'token', user: usuario(DUENO_ID + 1) })
    renderPage()

    expect(await screen.findByText('Publicado')).toBeInTheDocument()
    expect(screen.queryByText('published')).not.toBeInTheDocument()
  })

  it('muestra la fecha del suceso sin correrla por la zona horaria (#259)', async () => {
    vi.mocked(reportsService.getReport).mockResolvedValue(reporte({ eventDate: '2026-09-01' }))
    vi.mocked(reportsService.getMatches).mockResolvedValue([])
    renderPage()

    expect(await screen.findByText('Suceso: 1 de septiembre de 2026')).toBeInTheDocument()
  })

  it('muestra la galeria cuando el reporte tiene fotos extra', async () => {
    vi.mocked(reportsService.getReport).mockResolvedValue(
      reporte({ imageUrl: 'https://cdn/principal.jpg', extraImageUrls: ['https://cdn/extra-1.jpg'] })
    )
    vi.mocked(reportsService.getMatches).mockResolvedValue([])
    renderPage()

    expect(await screen.findByRole('button', { name: 'Ver foto 2 de 2' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('img', { name: 'Perra perdida en Caballito' })).toHaveAttribute(
      'src',
      'https://cdn/principal.jpg'
    )
  })

  it('muestra el distintivo del tipo de reporte (#257)', async () => {
    vi.mocked(reportsService.getReport).mockResolvedValue(reporte({ reportType: 'lost' }))
    vi.mocked(reportsService.getMatches).mockResolvedValue([])
    renderPage()

    expect(await screen.findByText('Mascota Perdida', { selector: 'span' })).toHaveClass('bg-lost')
  })
})

describe('ReportDetailPage coincidencias', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(reportsService.getReport).mockResolvedValue(reporte())
    vi.mocked(reportsService.getMatches).mockResolvedValue([coincidencia()])
  })

  afterEach(() => {
    useAuthStore.setState({ token: null, user: null })
  })

  it('el dueño confirma una coincidencia pendiente y ve la lista actualizada', async () => {
    useAuthStore.setState({ token: 'token', user: usuario(DUENO_ID) })
    vi.mocked(reportsService.confirmMatch).mockResolvedValue({
      matchId: 9,
      status: 'confirmed',
      confirmedAt: '2026-09-27T12:00:00.000Z',
    })
    const user = userEvent.setup()
    renderPage()

    const confirmar = await screen.findByRole('button', { name: 'Confirmar coincidencia' })
    vi.mocked(reportsService.getMatches).mockResolvedValue([coincidencia({ status: 'confirmed' })])
    await user.click(confirmar)

    expect(await screen.findByText('Coincidencia confirmada')).toBeInTheDocument()
    expect(reportsService.confirmMatch).toHaveBeenCalledWith(5, 9)
    expect(screen.queryByRole('button', { name: 'Confirmar coincidencia' })).not.toBeInTheDocument()
  })

  it('el dueño descarta una coincidencia y deja de verla', async () => {
    useAuthStore.setState({ token: 'token', user: usuario(DUENO_ID) })
    vi.mocked(reportsService.rejectMatch).mockResolvedValue({
      matchId: 9,
      status: 'rejected',
      confirmedAt: null,
    })
    const user = userEvent.setup()
    renderPage()

    const descartar = await screen.findByRole('button', { name: 'Descartar' })
    vi.mocked(reportsService.getMatches).mockResolvedValue([])
    await user.click(descartar)

    expect(await screen.findByText('No se encontraron coincidencias todavía')).toBeInTheDocument()
    expect(reportsService.rejectMatch).toHaveBeenCalledWith(5, 9)
  })

  it('muestra en la tarjeta el error de la API si la decisión falla', async () => {
    useAuthStore.setState({ token: 'token', user: usuario(DUENO_ID) })
    vi.mocked(reportsService.confirmMatch).mockRejectedValue(
      new Error('La coincidencia ya fue rechazada')
    )
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Confirmar coincidencia' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('La coincidencia ya fue rechazada')
  })

  it('mientras decide una coincidencia, deshabilita las acciones de todas las demás', async () => {
    useAuthStore.setState({ token: 'token', user: usuario(DUENO_ID) })
    vi.mocked(reportsService.getMatches).mockResolvedValue([
      coincidencia({ matchId: 9 }),
      coincidencia({ matchId: 10, reportId: 22, title: 'Perra encontrada en Almagro' }),
    ])
    vi.mocked(reportsService.confirmMatch).mockReturnValue(new Promise(() => {}))
    const user = userEvent.setup()
    renderPage()

    const confirmar = await screen.findAllByRole('button', { name: 'Confirmar coincidencia' })
    expect(confirmar).toHaveLength(2)
    await user.click(confirmar[0])

    await waitFor(() => {
      for (const boton of screen.getAllByRole('button', { name: /Confirmar coincidencia|Descartar/ })) {
        expect(boton).toBeDisabled()
      }
    })
  })

  it('quien no es dueño ve las coincidencias pero no puede decidir', async () => {
    useAuthStore.setState({ token: 'token', user: usuario(DUENO_ID + 1) })
    renderPage()

    await waitFor(() =>
      expect(screen.getByText('Perra encontrada en Caballito')).toBeInTheDocument()
    )
    expect(screen.queryByRole('button', { name: 'Confirmar coincidencia' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Descartar' })).not.toBeInTheDocument()
  })
})

describe('ReportDetailPage mapa', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(reportsService.getMatches).mockResolvedValue([])
  })

  it('muestra un mapa con el pin en la ubicación del reporte', async () => {
    vi.mocked(reportsService.getReport).mockResolvedValue(
      reporte({ location: { lat: -34.6177, lng: -68.3301 }, locationAddress: 'San Rafael' })
    )
    renderPage()

    const mapa = await screen.findByRole('region', { name: 'Mapa de la ubicación' })
    expect(within(mapa).getByTestId('map')).toHaveAttribute('data-center', '-34.6177,-68.3301')
    const pin = within(mapa).getByTestId('marker')
    expect(pin).toHaveAttribute('data-position', '-34.6177,-68.3301')
    expect(pin).toHaveAttribute('data-draggable', 'false')
    expect(pin).toHaveAttribute('title', 'San Rafael')
  })

  it.each([
    ['lost', PIN_COLORS.lost],
    ['found', PIN_COLORS.found],
  ] as const)('el pin del mapa usa el color del tipo de reporte (%s)', async (reportType, color) => {
    vi.mocked(reportsService.getReport).mockResolvedValue(
      reporte({ reportType, location: { lat: -34.6177, lng: -68.3301 } })
    )
    renderPage()

    const mapa = await screen.findByRole('region', { name: 'Mapa de la ubicación' })
    expect(within(mapa).getByTestId('marker').getAttribute('data-icon-html')).toContain(color)
  })

  it('no muestra mapa si el reporte no tiene coordenadas', async () => {
    vi.mocked(reportsService.getReport).mockResolvedValue(reporte({ location: null }))
    renderPage()

    expect(await screen.findByText('Perra perdida en Caballito')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Mapa de la ubicación' })).not.toBeInTheDocument()
  })
})

describe('ReportDetailPage flyer propio', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(reportsService.getReport).mockResolvedValue(reporte())
    vi.mocked(reportsService.getMatches).mockResolvedValue([])
  })

  afterEach(() => {
    useAuthStore.setState({ token: null, user: null })
  })

  it('el dueño ve la opción de subir su propio flyer', async () => {
    useAuthStore.setState({ token: 'token', user: usuario(DUENO_ID) })
    renderPage()

    expect(await screen.findByText('o subí tu propio flyer')).toBeInTheDocument()
  })

  it.each([
    ['otro usuario logueado', usuario(DUENO_ID + 1)],
    ['un visitante sin sesión', null],
  ])('%s no ve la opción de subir un flyer propio', async (_caso, user) => {
    useAuthStore.setState({ token: user ? 'token' : null, user })
    renderPage()

    expect(await screen.findByText('Flyer para compartir')).toBeInTheDocument()
    expect(screen.queryByText('o subí tu propio flyer')).not.toBeInTheDocument()
  })

  // #311: el flyer propio pasa por la IA y no se sube a un reporte oculto
  it.each([
    [422, 'Su publicación no se puede subir debido a que no se detectan animales. Posible SPAM'],
    [409, 'Un reporte oculto por denuncias no se puede editar'],
  ])('con un %i muestra el mensaje del backend y no muestra el flyer', async (status, message) => {
    useAuthStore.setState({ token: 'token', user: usuario(DUENO_ID) })
    vi.mocked(getPresignedUrl).mockResolvedValue({
      uploadUrl: 'https://r2/upload',
      publicUrl: 'https://cdn/flyer.png',
      key: 'flyers/flyer.png',
    })
    vi.mocked(uploadToR2).mockResolvedValue(undefined)
    vi.mocked(reportsService.uploadCustomFlyer).mockRejectedValue(Object.assign(new Error(message), { status }))
    const user = userEvent.setup()
    renderPage()

    await screen.findByText('o subí tu propio flyer')
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
    await user.upload(input, new File(['x'], 'flyer.png', { type: 'image/png' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(screen.queryByAltText('Flyer del reporte')).not.toBeInTheDocument()
  })
})

// navegar entre reportes con el destino en caché no reutiliza el estado del anterior
describe('ReportDetailPage cambio de reporte', () => {
  afterEach(() => {
    useAuthStore.setState({ token: null, user: null })
  })

  it('al pasar a otro reporte en caché no muestra el flyer del anterior', async () => {
    vi.clearAllMocks()
    vi.mocked(reportsService.getReport).mockImplementation(async (id) =>
      reporte({ id, title: `Reporte ${id}` })
    )
    vi.mocked(reportsService.getMatches).mockResolvedValue([])
    vi.mocked(reportsService.getFlyer).mockResolvedValue({ flyerUrl: 'https://cdn/flyer-5.png' })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
    client.setQueryData(reportDetailQueryKey(6), reporte({ id: 6, title: 'Reporte 6' }))
    const { Wrapper } = createQueryWrapper(client)
    const user = userEvent.setup()
    render(
      <Wrapper>
        <MemoryRouter initialEntries={['/reports/5']}>
          <Link to='/reports/6'>ir al reporte 6</Link>
          <Routes>
            <Route path='/reports/:id' element={<ReportDetailPage />} />
          </Routes>
        </MemoryRouter>
      </Wrapper>
    )

    await user.click(await screen.findByRole('button', { name: 'Generar flyer' }))
    expect(await screen.findByAltText('Flyer del reporte')).toHaveAttribute('src', 'https://cdn/flyer-5.png')

    await user.click(screen.getByRole('link', { name: 'ir al reporte 6' }))

    expect(await screen.findByRole('heading', { name: 'Reporte 6' })).toBeInTheDocument()
    expect(screen.queryByAltText('Flyer del reporte')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Generar flyer' })).toBeInTheDocument()
  })
})

// getVisibleById responde 404 si el reporte ya no se puede ver (#187)
describe('ReportDetailPage reporte no disponible', () => {
  afterEach(() => {
    useAuthStore.setState({ token: null, user: null })
  })

  it('con un 404 avisa que el reporte ya no está disponible y ofrece volver al feed', async () => {
    vi.mocked(reportsService.getReport).mockRejectedValue(
      Object.assign(new Error('Reporte no encontrado'), { status: 404 })
    )
    renderPage()

    expect(await screen.findByRole('heading', { name: 'Este reporte ya no está disponible' })).toBeInTheDocument()
    expect(screen.queryByText('Error al cargar el reporte')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a reportes' })).toHaveAttribute('href', '/reports')
  })

  it('otro error mantiene el mensaje genérico', async () => {
    vi.mocked(reportsService.getReport).mockRejectedValue(
      Object.assign(new Error('Error inesperado'), { status: 500 })
    )
    renderPage()

    expect(await screen.findByText('Error al cargar el reporte')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Este reporte ya no está disponible' })).not.toBeInTheDocument()
  })
})
