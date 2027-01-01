export function receipt(net, region) {
  const tax = Math.round(net * (region==='CA' ? .075 : region==='NY' ? .08 : 0));
  return {net,tax,total:net+tax};
}
