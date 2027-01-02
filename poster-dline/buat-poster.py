import subprocess
from pathlib import Path

folder = Path('/home/container/poster-dline')
font = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
regular = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
source = str(folder / 'contoh-asli.jpg')
posters = [
 ('01-ojek.jpg', 'PERJALANAN', 'LEBIH MUDAH', ['Butuh antar jemput?', 'Pesan ojek DLINE', 'untuk perjalananmu.'], 'OJEK PENUMPANG'),
 ('02-belanja.jpg', 'BUTUH BELANJA?', 'DLINE BANTU!', ['Pasar, toko, atau', 'minimarket.', 'Sebutkan kebutuhanmu.'], 'JASA BELANJA'),
 ('03-antar-barang.jpg', 'KIRIM BARANG', 'LEBIH PRAKTIS', ['Ada barang yang', 'perlu diantar?', 'Hubungi DLINE.'], 'ANTAR BARANG'),
]
def text(value, x, y, size, color='white', face=font):
 return f"drawtext=fontfile='{face}':text='{value}':x={x}:y={y}:fontsize={size}:fontcolor={color}"
for filename, first, second, lines, service in posters:
 filters = [
 '[0:v]format=rgba,drawbox=x=0:y=0:w=1080:h=1350:color=0x111111:t=fill,drawbox=x=0:y=0:w=1080:h=20:color=0xF7C82C:t=fill[bg]',
 '[1:v]crop=630:650:0:200,scale=620:640,format=rgba[art]',
 '[bg][art]overlay=460:380:format=auto',
 'drawbox=x=0:y=1080:w=1080:h=270:color=0xF7C82C:t=fill',
 'drawbox=x=40:y=58:w=12:h=74:color=0xF7C82C:t=fill',
 text('DLINE',72,54,78,'0xF7C82C'),
 text('OJEK ONLINE',75,145,25,'white',regular),
 text(first,44,230,65),
 text(second,44,310,65,'0xF7C82C'),
 text(service,46,450,29,'0xF7C82C'),
 *[text(line,46,510+i*54,29,'white',regular) for i,line in enumerate(lines)],
 text('PESAN SEKARANG',46,1123,42,'0x111111'),
 text('WhatsApp 0821 5003 0736',46,1195,47,'0x111111'),
 text('Ojek  •  Belanja  •  Antar barang',46,1270,26,'0x111111',regular),
 ]
 cmd=['ffmpeg','-hide_banner','-loglevel','error','-y','-f','lavfi','-i','color=c=0x111111:s=1080x1350:d=1', '-i',source,'-filter_complex', ';'.join(filters[:3])+','+','.join(filters[3:]),'-frames:v','1','-q:v','2',str(folder/filename)]
 subprocess.run(cmd,check=True)
 print('Dibuat:', filename)
