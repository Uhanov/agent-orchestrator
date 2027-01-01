export function lookup(products, requested) {
  return requested.map(id=>products.find(p=>p.id===id)??null);
}
