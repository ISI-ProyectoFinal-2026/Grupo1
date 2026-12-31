import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import FeedPage from '@/pages/reports/FeedPage'
import * as geoService from '@/services/geo.service'
import * as reportsService from '@/services/reports.service'
import * as adsService from '@/services/ads.service'
import { moveMapTo, resetLeafletMock } from '@/test/react-leaflet-mock'
import { createQueryWrapper } from '@/test/query-wrapper'
import type { CursorPage } from '@/types/pagination.types'
import type { ReportDTO } from '@/types/report.types'

vi.mock('@/services/reports.service')
vi.mock('@/services/geo.service')
vi.mock('react-leaflet', () => import('@/test/react-leaflet-mock'))

// publicidad (#30): sin anuncios ni comercios cercanos salvo que el test los pida
vi.mock('@/services/ads.service', () => ({
  getAdFor: vi.fn().mockResolvedValue(null),
  getNearbyBusinesses: vi.fn().mockResolvedValue([]),
  recordAdEvent: vi.fn().mockResolvedValue(undefined),
  flagAd: vi.fn().mockResolvedValue(undefined),
}))

function reporte(overrides: Partial<ReportDTO> = {}): ReportDTO {
  return {
    id: 5,
    userId: 7,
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

function pagina(items: ReportDTO[], nextCursor: string | null = null): CursorPage<ReportDTO> {
  return { items, nextCursor }
}

function renderPage() {
  const { Wrapper } = createQueryWrapper()
  return render(
    <Wrapper>
      <MemoryRouter>
        <FeedPage />
      </MemoryRouter>
    </Wrapper>
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  resetLeafletMock()
  vi.mocked(reportsService.listReports).mockResolvedValue(pagina([reporte()]))
  vi.mocked(geoService.listMapReports).mockResolvedValue([])
  vi.mocked(adsService.getAdFor).mockResolvedValue(null)
})

describe('FeedPage: publicidad', () => {
  it('intercala el banner después de las primeras tarjetas', async () => {
    vi.mocked(reportsService.listReports).mockResolvedValue(pagina([1, 2, 3, 4, 5].map((id) => reporte({ id, title: `Reporte ${id}`, createdAt: `2026-09-1${9 - id}T10:00:00.000Z` }))))
    vi.mocked(adsService.getAdFor).mockResolvedValue({
      id: 7,
      title: 'Baño y corte -20%',
      body: 'Turnos',
      imageUrl: 'https://pub.r2.dev/ad.jpg',
      business: { id: 3, name: 'Veterinaria Demo', category: 'VETERINARIA' },
      segmented: false,
      isOwn: false,
    })
    renderPage()

    const banner = await screen.findByRole('complementary', { name: 'Publicidad' })
    const items = screen.getAllByRole('listitem')
    expect(items[3]).toContainElement(banner)
    expect(adsService.getAdFor).toHaveBeenCalledWith('feed', undefined)
  })

  it('sin anuncio no deja un hueco en la grilla', async () => {
    vi.mocked(reportsService.listReports).mockResolvedValue(pagina([1, 2, 3, 4].map((id) => reporte({ id, title: `Reporte ${id}` }))))
    renderPage()

    await screen.findByText('Reporte 1')
    await waitFor(() => expect(adsService.getAdFor).toHaveBeenCalled())
    expect(screen.getAllByRole('listitem')).toHaveLength(4)
  })
})

describe('FeedPage: listado', () => {
  it('pide solo los reportes publicados y los muestra', async () => {
    renderPage()

    expect(await screen.findByText('Perra perdida en Caballito')).toBeInTheDocument()
    expect(reportsService.listReports).toHaveBeenCalledWith({
      status: 'published',
      type: undefined,
      zone: undefined,
      dateFrom: undefined,
      dateTo: undefined,
    }, undefined)
    expect(screen.getByRole('link', { name: /Perra perdida en Caballito/ })).toHaveAttribute(
      'href',
      '/reports/5'
    )
  })

  it('respeta el orden que devuelve el backend', async () => {
    vi.mocked(reportsService.listReports).mockResolvedValue(
      pagina([reporte({ id: 2, title: 'Primero' }), reporte({ id: 1, title: 'Segundo' })])
    )

    renderPage()

    await screen.findByText('Primero')
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Primero', 'Segundo'])
  })

  it('tiene un link para crear un reporte', async () => {
    renderPage()

    expect((await screen.findAllByRole('link', { name: 'Crear Reporte' }))[0]).toHaveAttribute(
      'href',
      '/reports/new'
    )
  })

  it('muestra el spinner mientras carga', () => {
    vi.mocked(reportsService.listReports).mockReturnValue(new Promise(() => {}))

    renderPage()

    expect(screen.getByRole('status', { name: 'Cargando' })).toBeInTheDocument()
  })

  it('avisa cuando no hay reportes', async () => {
    vi.mocked(reportsService.listReports).mockResolvedValue(pagina([]))

    renderPage()

    expect(
      await screen.findByText('No hay reportes que coincidan con tus filtros')
    ).toBeInTheDocument()
  })

  it('muestra el error si falla la carga', async () => {
    vi.mocked(reportsService.listReports).mockRejectedValue(new Error('boom'))

    renderPage()

    expect(await screen.findByText(/Error al cargar reportes/)).toBeInTheDocument()
    expect(screen.queryByText('Perra perdida en Caballito')).not.toBeInTheDocument()
  })
})

describe('FeedPage: filtros', () => {
  it('vuelve a pedir los reportes con el tipo elegido', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Perra perdida en Caballito')

    await user.selectOptions(screen.getByLabelText('Tipo'), 'found')

    await waitFor(() =>
      expect(reportsService.listReports).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: 'published', type: 'found' }),
        undefined
      )
    )
  })

  it('filtra por zona y rango de fechas', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Perra perdida en Caballito')

    await user.type(screen.getByLabelText('Zona'), 'Palermo')
    await user.type(screen.getByLabelText('Desde'), '2026-09-01')
    await user.type(screen.getByLabelText('Hasta'), '2026-09-30')

    await waitFor(() =>
      expect(reportsService.listReports).toHaveBeenLastCalledWith({
        status: 'published',
        type: undefined,
        zone: 'Palermo',
        dateFrom: '2026-09-01',
        dateTo: '2026-09-30',
      }, undefined)
    )
  })

  it('al volver a "Todos" deja de filtrar por tipo', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Perra perdida en Caballito')

    await user.selectOptions(screen.getByLabelText('Tipo'), 'lost')
    await user.selectOptions(screen.getByLabelText('Tipo'), '')

    await waitFor(() =>
      expect(reportsService.listReports).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: undefined }),
        undefined
      )
    )
  })
})

describe('FeedPage: filtro de zona con espera (#339)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('escribir la zona dispara un solo pedido tras 300 ms sin cambios', async () => {
    renderPage()
    await screen.findByText('Perra perdida en Caballito')
    vi.mocked(reportsService.listReports).mockClear()
    vi.useFakeTimers()

    const zona = screen.getByLabelText('Zona')
    for (const texto of ['P', 'Pa', 'Pal', 'Pale', 'Paler', 'Palerm', 'Palermo']) {
      fireEvent.change(zona, { target: { value: texto } })
      act(() => vi.advanceTimersByTime(100))
    }
    act(() => vi.advanceTimersByTime(199))
    expect(reportsService.listReports).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(1))
    expect(reportsService.listReports).toHaveBeenCalledTimes(1)
    expect(reportsService.listReports).toHaveBeenCalledWith(expect.objectContaining({ zone: 'Palermo' }), undefined)
  })
})

describe('FeedPage: paginado (#339)', () => {
  it('"Cargar más" agrega la página siguiente y desaparece al terminar', async () => {
    const user = userEvent.setup()
    vi.mocked(reportsService.listReports)
      .mockResolvedValueOnce(pagina([reporte({ id: 2, title: 'Reporte 2' })], 'cursor-1'))
      .mockResolvedValueOnce(pagina([reporte({ id: 1, title: 'Reporte 1' })]))
    renderPage()

    await screen.findByText('Reporte 2')
    expect(screen.getByText(/reportes más recientes/)).toHaveTextContent('Mostrando los 1 reportes más recientes')
    await user.click(screen.getByRole('button', { name: 'Cargar más' }))

    expect(await screen.findByText('Reporte 1')).toBeInTheDocument()
    expect(screen.getByText('Reporte 2')).toBeInTheDocument()
    expect(reportsService.listReports).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'published' }),
      'cursor-1'
    )
    expect(screen.queryByRole('button', { name: 'Cargar más' })).not.toBeInTheDocument()
  })

  it('si falla la página siguiente conserva lo cargado y permite reintentar', async () => {
    const user = userEvent.setup()
    vi.mocked(reportsService.listReports)
      .mockResolvedValueOnce(pagina([reporte({ id: 2, title: 'Reporte 2' })], 'cursor-1'))
      .mockRejectedValueOnce(new Error('boom'))
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Cargar más' }))

    expect(await screen.findByText(/No se pudieron cargar más reportes/)).toBeInTheDocument()
    expect(screen.getByText('Reporte 2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cargar más' })).toBeEnabled()
  })
})

describe('FeedPage: vista de mapa', () => {
  const area = { swLat: -34.7, swLng: -68.4, neLat: -34.5, neLng: -68.2 }

  async function abrirMapa() {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Perra perdida en Caballito')
    await user.click(screen.getByRole('button', { name: /Mapa/ }))
    return user
  }

  it('carga los reportes del area visible con los endpoints geo, sin usar el listado', async () => {
    vi.mocked(geoService.listMapReports).mockResolvedValue([
      reporte({ id: 9, location: { lat: -34.62, lng: -68.33 } }),
    ])
    vi.mocked(reportsService.listReports).mockClear()

    await abrirMapa()

    await waitFor(() => expect(screen.getAllByTestId('marker')).toHaveLength(1))
    expect(geoService.listMapReports).toHaveBeenCalledWith(
      area,
      { type: undefined, zone: undefined, dateFrom: undefined, dateTo: undefined },
      expect.any(AbortSignal)
    )
  })

  it('al mover el mapa pide el area nueva una sola vez, cuando deja de moverse', async () => {
    await abrirMapa()
    await waitFor(() => expect(geoService.listMapReports).toHaveBeenCalledTimes(1))

    moveMapTo({ south: -35, west: -69, north: -34.9, east: -68.9 })
    moveMapTo({ south: -35.1, west: -69.1, north: -35, east: -69 })

    expect(geoService.listMapReports).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(geoService.listMapReports).toHaveBeenCalledTimes(2))
    expect(geoService.listMapReports).toHaveBeenLastCalledWith(
      { swLat: -35.1, swLng: -69.1, neLat: -35, neLng: -69 },
      expect.any(Object),
      expect.any(AbortSignal)
    )
  })

  it('respeta los filtros activos al cargar el area visible', async () => {
    const user = await abrirMapa()
    await waitFor(() => expect(geoService.listMapReports).toHaveBeenCalled())

    await user.selectOptions(screen.getByLabelText('Tipo'), 'found')
    await user.type(screen.getByLabelText('Zona'), 'Centro')

    await waitFor(() =>
      expect(geoService.listMapReports).toHaveBeenLastCalledWith(
        area,
        { type: 'found', zone: 'Centro', dateFrom: undefined, dateTo: undefined },
        expect.any(AbortSignal)
      )
    )
  })

  it('avisa que no hay reportes en la zona sin sacar el mapa', async () => {
    await abrirMapa()

    expect(await screen.findByText('No hay reportes en esta zona del mapa')).toBeInTheDocument()
    expect(screen.getByTestId('map')).toBeInTheDocument()
    expect(screen.queryByText('Perra perdida en Caballito')).not.toBeInTheDocument()
  })

  it('muestra el error si falla la carga del mapa', async () => {
    vi.mocked(geoService.listMapReports).mockRejectedValue(new Error('boom'))

    await abrirMapa()

    expect(await screen.findByText(/Error al cargar reportes/)).toBeInTheDocument()
    expect(screen.getByTestId('map')).toBeInTheDocument()
  })

  it('vuelve a la lista al elegir "Lista"', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Perra perdida en Caballito')

    await user.click(screen.getByRole('button', { name: /Mapa/ }))
    await user.click(screen.getByRole('button', { name: /Lista/ }))

    expect(screen.getByText('Perra perdida en Caballito')).toBeInTheDocument()
  })
})

describe('FeedPage: aviso de la pantalla anterior', () => {
  it('muestra el aviso que llega en el state, por ejemplo al eliminar un reporte', async () => {
    const { Wrapper } = createQueryWrapper()
    render(
      <Wrapper>
        <MemoryRouter initialEntries={[{ pathname: '/reports', state: { message: 'Reporte eliminado' } }]}>
          <FeedPage />
        </MemoryRouter>
      </Wrapper>
    )

    expect(await screen.findByText('Reporte eliminado')).toBeInTheDocument()
  })

  it('sin aviso no muestra nada extra', async () => {
    renderPage()

    await waitFor(() => expect(reportsService.listReports).toHaveBeenCalled())
    expect(screen.queryByText('Reporte eliminado')).not.toBeInTheDocument()
  })
})
