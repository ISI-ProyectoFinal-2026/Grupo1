import { E2E_PHOTO, expect, loginAs, test } from './fixtures.ts'
import { FRONTEND_URL } from './support/env.ts'

// #288: the uploaded file must not carry the hidden location of the original photo
test('F17: a photo is resized and loses its hidden location before being uploaded', async ({ page, users }) => {
  expect(E2E_PHOTO.buffer.includes('Exif')).toBe(true)
  const owner = await users.create('f17')
  let presigned: { contentType: string; fileSize: number } | undefined
  page.on('request', (request) => {
    if (request.url().endsWith('/api/uploads/presign')) presigned = request.postDataJSON()
  })

  await loginAs(page, owner)
  await page.goto('/reports/new')
  const upload = page.waitForRequest(`${FRONTEND_URL}/e2e-r2-upload`)
  await page.locator('input[type=file]').setInputFiles(E2E_PHOTO)
  const uploaded = (await upload).postDataBuffer()!

  expect(uploaded.includes('Exif')).toBe(false)
  expect(presigned).toMatchObject({ contentType: 'image/jpeg', fileSize: uploaded.length })

  // the 3000x2000 original is displayed upright (rotated 90°), at most 2048 px on its long side
  const size = await page.evaluate(async (base64) => {
    const image = new Image()
    image.src = `data:image/jpeg;base64,${base64}`
    await image.decode()
    return [image.naturalWidth, image.naturalHeight]
  }, uploaded.toString('base64'))
  expect(size).toEqual([1365, 2048])
})
