import importlib.util, pathlib, tempfile, unittest, copy
spec=importlib.util.spec_from_file_location('u',pathlib.Path(__file__).with_name('UPDATE-NBPLAZA.py'));u=importlib.util.module_from_spec(spec);spec.loader.exec_module(u)
URL='https://www.nbplaza.com.my/msi-laptop/12345-test.html'
TITLE='MSI Modern 14 Laptop (Intel, 16GB, 512GB SSD)'
def detail(stock='In Stock',price='2,579.00',extra=''):
 return f'''<main id="main"><h1>{TITLE}</h1><div class="product-prices"><div class="current-price"><span content="{price.replace(',','')}">RM{price}</span></div><span class="regular-price">RM5,999</span></div><form id="add-to-cart-or-refresh"><input name="id_product" value="12345"><span id="product-availability">{stock}</span>{extra}</form><dl class="data-sheet"><dt>CPU / Processor</dt><dd>Intel Core 5</dd><dt>RAM</dt><dd>16GB</dd><dt>Storage</dt><dd>512GB SSD</dd></dl><div class="related"><span>RM1,000</span>In Stock</div></main>'''
class Tests(unittest.TestCase):
 def test_markup(self):
  self.assertEqual(u.selling(2579),2890);self.assertEqual(u.selling(3679),4130);self.assertEqual(u.selling(4209),4630);self.assertEqual(u.selling(1000),1250)
 def test_in_stock(self):
  r=u.parse_detail(detail(),URL,'12345');self.assertEqual(r['stock'],'in-stock');self.assertEqual(r['cost'],2579);self.assertTrue(any('16GB' in s for s in r['specs']))
 def test_oos(self):self.assertEqual(u.parse_detail(detail('Out-of-Stock'),URL,'12345')['stock'],'out-of-stock')
 def test_unknown(self):self.assertEqual(u.parse_detail(detail('Pre-order'),URL,'12345')['stock'],'unknown')
 def test_wrong_id(self):
  with self.assertRaises(ValueError):u.parse_detail(detail(),URL,'11111')
 def test_variant(self):
  x='<div class="product-variants"><div class="product-variants-item"><label class="control-label">RAM</label><select><option selected>16GB</option><option>32GB</option></select></div></div>'
  r=u.parse_detail(detail(extra=x),URL,'12345');self.assertTrue(r['hasOptions']);self.assertEqual(r['selectedOptions'],['RAM: 16GB'])
 def test_listing(self):
  html=f'<div id="js-product-list-top">Showing 1-1 of 1 item(s)</div><div id="js-product-list"><article class="product-miniature"><h2 class="product-title"><a href="{URL}">{TITLE}</a></h2></article></div>'
  rows,n,next=u.listing(html,u.BASE);self.assertEqual(n,1);self.assertEqual(rows['12345']['title'],TITLE)
 def test_scoped_merge(self):
  other={'id':'VNP-X','type':'hardware','price':444};old={'id':'nb-plaza-p999','type':'laptop','price':333};i={'version':1512,'products':[other,old]};p=copy.deepcopy(i);r=u.parse_detail(detail(),URL,'12345')
  with tempfile.TemporaryDirectory() as tmp:
   ni,np,audit=u.build_catalogs(pathlib.Path(tmp),i,p,[r],'2026-12-17T05:57:00+08:00');self.assertEqual(np['products'][0],other);self.assertEqual(np['products'][1]['price'],0);self.assertEqual(np['products'][2]['price'],2890);self.assertNotIn('snapshotPrice',np['products'][2]);self.assertEqual(ni['products'][2]['snapshotPrice'],2579);self.assertTrue(np['products'][2]['photoUnavailable']);self.assertFalse(np['products'][2]['available']);self.assertTrue(ni['products'][2]['requiresSupplierConfirmation']);self.assertEqual(len(audit),2)
 def test_no_oos_price(self):
  r=u.parse_detail(detail('Out of stock'),URL,'12345');d={'version':1512,'products':[]}
  ni,np,_=u.build_catalogs(pathlib.Path('.'),d,d,[r],'2026-12-17');self.assertFalse(ni['products'][0]['snapshotPriceClear']);self.assertEqual(np['products'][0]['price'],0)
if __name__=='__main__':unittest.main(verbosity=2)
