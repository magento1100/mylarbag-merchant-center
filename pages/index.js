export default function Home() {
  return (
    <main style={{ padding: 24, fontFamily: 'system-ui, sans-serif' }}>
      <h1>Merchant Center Feed</h1>
      <p>Use <code>/api/gmc</code> to retrieve the XML feed.</p>
      <p>Add environment variables <code>SHOPIFY_STORE_DOMAIN</code> and <code>SHOPIFY_ADMIN_API_TOKEN</code>.</p>
    </main>
  )
}
