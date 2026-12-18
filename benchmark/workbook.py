"""Fill only the input cells of the versioned Vibegg workbook."""
from pathlib import Path
from string import ascii_uppercase
from xml.etree import ElementTree as ET
from zipfile import ZipFile

TEMPLATE = Path(__file__).resolve().parents[1] / 'agent-design/vibegg-benchmark.xlsx'
SETUP = ('model', 'budget', 'device', 'tools', 'base', 'brief', 'checks',
         'usage', 'pricing', 'preparation')
NS = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
ET.register_namespace('', NS[1:-1])


def write_workbook(destination, label, setup, rows):
    with ZipFile(TEMPLATE) as source:
        strings = [''.join(si.itertext()) for si in ET.fromstring(source.read('xl/sharedStrings.xml'))]
        sheets = {name: ET.fromstring(source.read(name)) for name in
                  ('xl/worksheets/sheet2.xml', 'xl/worksheets/sheet3.xml')}
        info, runs = ({c.attrib['r']: c for c in sheet.iter(NS + 'c')}
                      for sheet in sheets.values())

        def read(ref):
            cell = runs[ref]
            value = cell.findtext(NS + 'v')
            return strings[int(value)] if cell.get('t') == 's' else int(value)

        def put(cell, value):
            if len(cell):
                raise ValueError('expected empty template input cell')
            if isinstance(value, str):
                cell.set('t', 'inlineStr')
                ET.SubElement(ET.SubElement(cell, NS + 'is'), NS + 't').text = value
            elif value is not None:
                ET.SubElement(cell, NS + 'v').text = str(value)

        put(info['B4'], label)
        for i, key in enumerate(SETUP, 5):
            put(info[f'B{i}'], setup.get(key))
        positions = {(read(f'A{i}').split(' • ')[0], read(f'B{i}')): i for i in range(4, 18)}
        for row in rows:
            i = positions.pop((row['Task'], row['Arm']), None)
            if i is None or read(f'C{i}') != row['Order']:
                raise ValueError('unknown or duplicate row, or incorrect order for the pair')
            for col in ascii_uppercase[3:17]:
                put(runs[f'{col}{i}'], row[read(f'{col}3')])

        with ZipFile(destination, 'x') as out:
            for entry in source.infolist():
                data = source.read(entry)
                if entry.filename in sheets:
                    data = ET.tostring(sheets[entry.filename], encoding='utf-8', xml_declaration=True)
                out.writestr(entry, data)
