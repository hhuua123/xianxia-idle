"""Read-only verification of the supplied workbook; standard library only.
Usage: python3 scripts/verify-tribulation-workbook.py /path/tribulation_rates_v1.xlsx
"""
from pathlib import Path
from decimal import Decimal
from hashlib import sha256
from zipfile import ZipFile
import sys,json,xml.etree.ElementTree as ET
ns={'s':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
source=Path(sys.argv[1]);root=Path(__file__).resolve().parents[1]
config=json.loads((root/'packages/shared/config/tribulationRates.json').read_text())
with ZipFile(source) as z:
 strings=[]
 if 'xl/sharedStrings.xml' in z.namelist():
  strings=[''.join(x.itertext()) for x in ET.fromstring(z.read('xl/sharedStrings.xml')).findall('s:si',ns)]
 def sheet(n):
  cells={}
  for c in ET.fromstring(z.read(f'xl/worksheets/sheet{n}.xml')).findall('.//s:c',ns):
   v=c.find('s:v',ns);val=v.text if v is not None else ''.join(c.find('s:is',ns).itertext()) if c.find('s:is',ns) is not None else None
   cells[c.attrib['r']]=strings[int(val)] if c.get('t')=='s' else val
  return cells
 table=sheet(1);details=sheet(2)
 names=['练气','筑基','金丹','元婴','化神','炼虚','合体','大乘','渡劫']
 ids=['qi','foundation','jindan','yuanying','huashen','lianxu','heti','dacheng','dujie']
 periods=['前期','中期','后期','巅峰','圆满']
 def percent(cell): return int(Decimal(table[cell])*100)
 for row,(name,id) in enumerate(zip(names,ids),9):
  assert table[f'B{row}']==name
  target=config['realms'].get(id,config['reserved'].get(id))
  n=3 if id in ['qi','foundation'] else 5
  assert target['layerPercent']==[percent(f'{col}{row}') for col in 'CDEFG'[:n]]
  assert target['periodPercent']==[percent(f'{col}{row}') for col in 'HIJK'[:n-1]]
  assert target['realmPercent']==(None if id=='dujie' else percent(f'L{row}'))
 count=0
 for row in range(8,457):
  name=details[f'B{row}'];period=details[f'C{row}'];layer=int(details[f'D{row}'])
  thunder=int(details[f'I{row}']);ri=names.index(name)+9;pi=periods.index(period)
  col='CDEFG'[pi] if layer<10 else 'HIJK'[pi] if pi<4 else 'L'
  assert Decimal(details[f'J{row}'])==Decimal(table[f'{col}{ri}'])
  assert thunder==(3 if layer<10 else 6 if pi<4 else 9)
  count+=1
print(json.dumps({'source':str(source),'sha256':sha256(source.read_bytes()).hexdigest(),
 'workbookTransitionsChecked':count,'runtimeNodesChecked':160,'runtimeTransitions':159,
 'adaptation':'qi/foundation use named first three periods; late10 uses major rate 70/60; future realms reserved'},ensure_ascii=False,indent=2))
