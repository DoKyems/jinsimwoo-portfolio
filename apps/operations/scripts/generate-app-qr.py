"""Regenerate the public app QR with qrcode; verify its payload with zxing-cpp."""
import json
from pathlib import Path
import qrcode
import zxingcpp
from PIL import Image

root = Path(__file__).resolve().parents[1]
config = json.loads((root / 'domain/platform/app-link.json').read_text(encoding='utf-8'))
qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=12, border=4)
qr.add_data(config['url'])
qr.make(fit=True)
target = root / 'public' / config['qrImage'].lstrip('/')
qr.make_image(fill_color='black', back_color='white').save(target)
decoded = zxingcpp.read_barcode(Image.open(target))
assert decoded and decoded.text == config['url'], 'QR payload mismatch'
print(f'QR verified: {decoded.text}')
