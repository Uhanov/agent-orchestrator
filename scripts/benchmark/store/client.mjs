export async function search(get, text) {
  const response = await get('/products');
  return response.body.map(item=>item.name);
}
