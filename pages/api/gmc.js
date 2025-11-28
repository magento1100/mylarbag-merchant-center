export default async function handler(req, res) {
  const storeDomain = process.env.SHOPIFY_STORE_DOMAIN
  const adminToken = process.env.SHOPIFY_ADMIN_API_TOKEN
  const collectionTitle = (req.query.collection_title || 'Merchant Center Feed').toString()
  const collectionIdParam = req.query.collection_id ? String(req.query.collection_id) : null

  if (!storeDomain || !adminToken) {
    res.status(500).json({ error: 'Missing SHOPIFY_STORE_DOMAIN or SHOPIFY_ADMIN_API_TOKEN' })
    return
  }

  const apiVersion = '2024-10'
  const baseUrl = `https://${storeDomain}`
  const headers = {
    'X-Shopify-Access-Token': adminToken,
    'Content-Type': 'application/json',
    Accept: 'application/json'
  }

  try {
    const currency = await getShopCurrency(baseUrl, apiVersion, headers)
    const collection = collectionIdParam
      ? { id: Number(collectionIdParam) }
      : await getCollectionByTitle(baseUrl, apiVersion, headers, collectionTitle)
    if (!collection) {
      res.status(404).json({ error: 'Collection not found', title: collectionTitle })
      return
    }

    const products = await getProductsForCollection(baseUrl, apiVersion, headers, collection.id)
    const xml = buildFeedXml(products, storeDomain, currency)
    res.setHeader('Content-Type', 'application/xml')
    res.status(200).send(xml)
  } catch (e) {
    res.status(500).json({ error: 'Failed to build feed', message: String(e && e.message ? e.message : e) })
  }
}

async function getShopCurrency(baseUrl, apiVersion, headers) {
  const resp = await fetch(`${baseUrl}/admin/api/${apiVersion}/shop.json`, { headers })
  if (!resp.ok) throw new Error('Shop request failed')
  const data = await resp.json()
  return data && data.shop && data.shop.currency ? data.shop.currency : 'USD'
}

async function getCollectionByTitle(baseUrl, apiVersion, headers, title) {
  const u = encodeURIComponent(title)
  const cResp = await fetch(`${baseUrl}/admin/api/${apiVersion}/custom_collections.json?title=${u}&limit=1`, { headers })
  if (!cResp.ok) throw new Error('Custom collections request failed')
  const cData = await cResp.json()
  if (cData && cData.custom_collections && cData.custom_collections.length) return cData.custom_collections[0]

  const sResp = await fetch(`${baseUrl}/admin/api/${apiVersion}/smart_collections.json?title=${u}&limit=1`, { headers })
  if (!sResp.ok) throw new Error('Smart collections request failed')
  const sData = await sResp.json()
  const sCol = sData && sData.smart_collections && sData.smart_collections.length ? sData.smart_collections[0] : null
  return sCol || null
}

async function getProductsForCollection(baseUrl, apiVersion, headers, collectionId) {
  let url = `${baseUrl}/admin/api/${apiVersion}/products.json?collection_id=${collectionId}&limit=250`
  const products = []
  while (true) {
    const resp = await fetch(url, { headers })
    if (!resp.ok) throw new Error('Products by collection request failed')
    const data = await resp.json()
    products.push(...(data.products || []))
    const link = resp.headers.get('link') || ''
    const isNext = link.includes('rel="next"')
    if (!isNext) break
    const m = link.match(/page_info=([^>;]+)/)
    if (!m) break
    const pageInfo = m[1]
    url = `${baseUrl}/admin/api/${apiVersion}/products.json?collection_id=${collectionId}&limit=250&page_info=${pageInfo}`
  }
  return products
}

function buildFeedXml(products, storeDomain, currency) {
  const items = []
  for (const p of products) {
    const image = p.image && p.image.src ? p.image.src : (p.images && p.images.length ? p.images[0].src : '')
    const availability = computeAvailability(p)
    const link = `https://${storeDomain}/products/${p.handle || ''}`
    for (const v of p.variants || []) {
      const price = v.price ? `${Number(v.price).toFixed(2)} ${currency}` : `0.00 ${currency}`
      const id = v.sku && v.sku.trim().length ? v.sku : `${p.id}-${v.id}`
      const title = v.title && v.title !== 'Default Title' ? `${p.title} ${v.title}` : p.title
      const gtin = v.barcode && v.barcode.trim().length ? `<g:gtin>${escapeXml(v.barcode)}</g:gtin>` : ''
      const item = `
        <item>
          <g:id>${escapeXml(id)}</g:id>
          <title>${escapeXml(title)}</title>
          <description>${escapeXml(p.body_html ? stripHtml(p.body_html) : p.title)}</description>
          <link>${escapeXml(link)}</link>
          <g:image_link>${escapeXml(image)}</g:image_link>
          <g:availability>${availability}</g:availability>
          <g:condition>new</g:condition>
          <g:brand>${escapeXml(p.vendor || '')}</g:brand>
          ${gtin}
          <g:price>${price}</g:price>
        </item>
      `
      items.push(item)
    }
  }

  const channel = `
    <channel>
      <title>Google Merchant Center Feed</title>
      <link>https://${storeDomain}/</link>
      <description>Products for Google Merchant Center</description>
      ${items.join('')}
    </channel>
  `

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">${channel}</rss>`
  return xml
}

function escapeXml(s) {
  const str = String(s || '')
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function stripHtml(s) {
  return String(s || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
}

function computeAvailability(p) {
  let total = 0
  for (const v of p.variants || []) {
    const q = typeof v.inventory_quantity === 'number' ? v.inventory_quantity : 0
    total += q
  }
  return total > 0 ? 'in stock' : 'out of stock'
}
