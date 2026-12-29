"""Build the employee PDF from the reviewed wording. Requires reportlab and Inter TTFs."""
from pathlib import Path
import json, re
from xml.sax.saxutils import escape
from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, Flowable
from reportlab.graphics.barcode.qr import QrCodeWidget
from reportlab.graphics.shapes import Drawing
from reportlab.graphics import renderPDF
from pypdf import PdfReader
ROOT=Path(__file__).resolve().parents[1]
DATA=json.loads((ROOT/'docs/employee-guide.json').read_text())
OUT=ROOT/'docs/FireTime_Mitarbeiterhandbuch.pdf'
FONTS=Path('/usr/share/fonts/truetype/artifacts/inter')
for name,file in [('Inter','Inter_400Regular.ttf'),('Inter-Bold','Inter_700Bold.ttf'),('Inter-Semi','Inter_600SemiBold.ttf')]:
 if not (FONTS/file).exists() and name=='Inter-Semi':file='Inter_700Bold.ttf'
 pdfmetrics.registerFont(TTFont(name,str(FONTS/file)))
pdfmetrics.registerFontFamily('Inter',normal='Inter',bold='Inter-Bold',italic='Inter',boldItalic='Inter-Bold')
NAVY=colors.HexColor('#142c44');BLUE=colors.HexColor('#2868c8');ORANGE=colors.HexColor('#ee8542');INK=colors.HexColor('#223449');MUTED=colors.HexColor('#617287');LIGHT=colors.HexColor('#eef4fa');LINE=colors.HexColor('#dce5ee')
WIDTH,HEIGHT=A4;MARGIN=44;CONTENT=WIDTH-2*MARGIN
styles={
 'body':ParagraphStyle('Body',fontName='Inter',fontSize=10.4,leading=15.4,textColor=INK,spaceAfter=9),
 'title':ParagraphStyle('Title',fontName='Inter-Bold',fontSize=24,leading=29,textColor=NAVY,spaceAfter=12),
 'path':ParagraphStyle('Path',fontName='Inter-Semi',fontSize=9.5,leading=14,textColor=BLUE,spaceAfter=20),
 'h':ParagraphStyle('Heading',fontName='Inter-Semi',fontSize=12,leading=16,textColor=NAVY,spaceBefore=9,spaceAfter=8),
 'cell':ParagraphStyle('Cell',fontName='Inter',fontSize=9.7,leading=14,textColor=INK),
 'head':ParagraphStyle('TableHeading',fontName='Inter-Semi',fontSize=9.5,leading=13,textColor=colors.white),
 'box':ParagraphStyle('Box',fontName='Inter',fontSize=9.8,leading=14.5,textColor=INK),
 'cover':ParagraphStyle('Cover',fontName='Inter',fontSize=11,leading=16,textColor=MUTED),
 'toc':ParagraphStyle('Contents',fontName='Inter-Semi',fontSize=10.3,leading=14.4,textColor=NAVY),
}
def clean(text):return str(text).replace('\u2011','-').replace('\u2013','-').replace('\u2014','-')
def P(text,style='body'):return Paragraph(clean(text),styles[style])
class Anchor(Flowable):
 def __init__(self,key,title):Flowable.__init__(self);self.key=key;self.title=title
 def wrap(self,w,h):return 0,0
 def draw(self):self.canv.bookmarkPage(self.key);self.canv.addOutlineEntry(self.title,self.key,0,False)
class Navigation(Flowable):
 def __init__(self):Flowable.__init__(self);self.width=CONTENT;self.height=86
 def draw(self):
  c=self.canv;c.setFillColor(NAVY);c.roundRect(0,14,self.width,64,9,fill=1,stroke=0)
  for i,label in enumerate(['Start','Zeit','Verfügbarkeit','Aufgaben','Mehr']):
   x=self.width*(i+.5)/5;y=55;c.setStrokeColor(colors.HexColor('#c0d3e6'));c.setLineWidth(1.25)
   if i==0:
    p=c.beginPath();p.moveTo(x-7,y);p.lineTo(x,y+6);p.lineTo(x+7,y);p.lineTo(x+7,y-8);p.lineTo(x+2,y-8);p.lineTo(x+2,y-3);p.lineTo(x-2,y-3);p.lineTo(x-2,y-8);p.lineTo(x-7,y-8);p.close();c.drawPath(p)
   elif i==1:c.circle(x,y-1,8,stroke=1);c.line(x,y+4,x,y-1);c.line(x,y-1,x+4,y-3)
   elif i==2:
    c.roundRect(x-8,y-8,16,15,2,stroke=1,fill=0);c.line(x-8,y+2,x+8,y+2);c.line(x-4,y+9,x-4,y+5);c.line(x+4,y+9,x+4,y+5)
   elif i==3:
    c.roundRect(x-7,y-9,14,18,2,stroke=1,fill=0)
    for v in [4,0,-4]:c.line(x-3,y+v,x+4,y+v)
   else:
    for v in [-5,0,5]:c.line(x-7,y+v,x+7,y+v)
   c.setFillColor(colors.HexColor('#e6f0fa'));c.setFont('Inter-Semi',9.4);c.drawCentredString(x,27,label)
  c.setFillColor(MUTED);c.setFont('Inter',8);c.drawString(0,2,'Menüleiste am Handy')
class Cover(Flowable):
 def __init__(self):Flowable.__init__(self);self.width=CONTENT;self.height=710
 def draw(self):
  c=self.canv;c.bookmarkPage('inhalt');c.addOutlineEntry('Inhalt','inhalt',0,False)
  c.setFillColor(ORANGE);c.roundRect(0,673,7,24,3,fill=1,stroke=0);c.setFillColor(NAVY);c.setFont('Inter-Bold',15);c.drawString(19,677,'FireTime Pro')
  c.setFont('Inter-Bold',30);c.drawString(0,613,'Bedienungsanleitung');c.drawString(0,572,'für Mitarbeiter')
  c.setFillColor(MUTED);c.setFont('Inter',10.5);c.drawString(0,541,'Stand '+DATA['date']);c.setStrokeColor(ORANGE);c.setLineWidth(3);c.line(0,518,52,518)
  c.setFillColor(NAVY);c.setFont('Inter-Semi',12);c.drawString(0,480,'Inhalt')
  per_column=(len(DATA['chapters'])+1)//2;col=(CONTENT-30)/2
  for i,chapter in enumerate(DATA['chapters']):
   label=chapter.get('shortTitle',chapter['title'])
   x=0 if i<per_column else col+30;y=447-(i%per_column)*35
   c.setFillColor(BLUE);c.setFont('Inter-Semi',10);c.drawString(x,y,f'{i+2:02d}')
   para=P(label,'toc');_,h=para.wrap(col-32,40);para.drawOn(c,x+30,y+9-h)
   c.linkRect('',chapter['id'],(x,y-12,x+col,y+17),relative=1,thickness=0)
  c.setStrokeColor(LINE);c.setLineWidth(.7);c.line(0,184,CONTENT,184)
  para=P('Die Anleitung beschreibt die Mitarbeiteransicht. Am Computer stehen die Menüs links, am Handy unten und unter „Mehr“.','cover');_,h=para.wrap(CONTENT-120,80);para.drawOn(c,0,149-h)
  link=P('<link href="'+escape(DATA['url'])+'" color="#2868c8"><b>FireTime öffnen</b></link>','body');_,h=link.wrap(CONTENT-120,30);link.drawOn(c,0,77)
  c.setFont('Inter',9.5);c.setFillColor(BLUE);c.drawString(0,51,DATA['url'])
  c.linkURL(DATA['url'],(0,47,pdfmetrics.stringWidth(DATA['url'],'Inter',9.5),64),relative=1,thickness=0)
  qr=QrCodeWidget(DATA['url']);bounds=qr.getBounds();size=88;drawing=Drawing(size,size,transform=[size/(bounds[2]-bounds[0]),0,0,size/(bounds[3]-bounds[1]),0,0]);drawing.add(qr);renderPDF.draw(drawing,c,CONTENT-94,73)
  c.setFont('Inter',8);c.setFillColor(MUTED);c.drawRightString(CONTENT,59,'Webseite öffnen')
  c.setFont('Inter',8.5);c.drawString(0,15,'Die vollständige Anleitung ist auch direkt in der App unter „Anleitung“ verlinkt.')
def steps(items):
 result=[]
 for i,item in enumerate(items,1):
  number=P('<b>'+str(i)+'</b>','path');body=P(item)
  table=Table([[number,body]],colWidths=[27,CONTENT-27]);table.setStyle(TableStyle([('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),0),('RIGHTPADDING',(0,0),(-1,-1),0),('TOPPADDING',(0,0),(-1,-1),3),('BOTTOMPADDING',(0,0),(-1,-1),5)]));result.append(table)
 result.append(Spacer(1,5));return result
def table(block):
 rows=[[P(t,'head') for t in block['headers']]]+[[P(v,'cell') for v in row] for row in block['rows']]
 widths=[CONTENT*.29,CONTENT*.71]
 t=Table(rows,colWidths=widths,repeatRows=1,hAlign='LEFT');style=[('BACKGROUND',(0,0),(-1,0),NAVY),('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),10),('RIGHTPADDING',(0,0),(-1,-1),10),('TOPPADDING',(0,0),(-1,-1),9),('BOTTOMPADDING',(0,0),(-1,-1),9),('LINEBELOW',(0,0),(-1,0),.6,NAVY)]
 for i in range(1,len(rows)):style.extend([('BACKGROUND',(0,i),(-1,i),LIGHT if i%2 else colors.white),('LINEBELOW',(0,i),(-1,i),.5,LINE)])
 t.setStyle(TableStyle(style));return [t,Spacer(1,12)]
def box(block):
 text='<b>'+block['title']+'</b><br/>'+block['text'];t=Table([[P(text,'box')]],colWidths=[CONTENT]);t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,-1),LIGHT),('LINEBEFORE',(0,0),(0,0),3,BLUE),('LEFTPADDING',(0,0),(-1,-1),13),('RIGHTPADDING',(0,0),(-1,-1),13),('TOPPADDING',(0,0),(-1,-1),11),('BOTTOMPADDING',(0,0),(-1,-1),11)]));return [Spacer(1,6),t,Spacer(1,6)]
def footer(c,doc):
 c.saveState();c.setStrokeColor(LINE);c.setLineWidth(.6);c.line(MARGIN,42,WIDTH-MARGIN,42);c.setFont('Inter',8);c.setFillColor(MUTED);c.drawString(MARGIN,28,'FireTime Pro  /  Mitarbeiter');c.drawCentredString(WIDTH/2,28,'Stand '+DATA['date']);c.drawRightString(WIDTH-MARGIN,28,str(doc.page)+' / '+str(len(DATA['chapters'])+1))
 if doc.page>1:
  c.setFont('Inter-Semi',9);c.setFillColor(NAVY);c.drawString(MARGIN,HEIGHT-35,'FireTime Pro');c.setFillColor(ORANGE);c.rect(MARGIN,HEIGHT-43,21,2,fill=1,stroke=0);c.setFillColor(BLUE);c.setFont('Inter',8);c.drawRightString(WIDTH-MARGIN,HEIGHT-35,'Zum Inhalt');c.linkRect('','inhalt',(WIDTH-MARGIN-63,HEIGHT-41,WIDTH-MARGIN,HEIGHT-27),relative=0,thickness=0)
 c.restoreState()
story=[Cover()];measure=[]
for chapter in DATA['chapters']:
 page=[Anchor(chapter['id'],chapter['title']),P(chapter['title'],'title'),P(chapter['path'],'path')]
 for block in chapter['blocks']:
  kind=block['type']
  if kind=='p':page.append(P(block['text']))
  elif kind=='h':page.append(P(block['text'],'h'))
  elif kind=='steps':page.extend(steps(block['items']))
  elif kind=='table':page.extend(table(block))
  elif kind=='box':page.extend(box(block))
  elif kind=='nav':page.append(Navigation())
 total=0
 for flowable in page:
  _,h=flowable.wrap(CONTENT,HEIGHT);total+=h+flowable.getSpaceBefore()+flowable.getSpaceAfter()
 measure.append((chapter['id'],round(total,1)))
 if total>HEIGHT-116:raise ValueError('Chapter does not fit: '+str(measure[-1]))
 story.append(PageBreak());story.extend(page)
OUT.parent.mkdir(parents=True,exist_ok=True)
doc=SimpleDocTemplate(str(OUT),pagesize=A4,leftMargin=MARGIN,rightMargin=MARGIN,topMargin=66,bottomMargin=50,title='FireTime Pro - Bedienungsanleitung für Mitarbeiter',author='FireTime Pro',subject='Mitarbeiteransicht, Menüwege und Arbeitsabläufe',allowSplitting=1)
doc.build(story,onFirstPage=footer,onLaterPages=footer)
reader=PdfReader(OUT);assert len(reader.pages)==len(DATA['chapters'])+1,(len(reader.pages),measure)
text='\n'.join(p.extract_text() for p in reader.pages)
for word in ['Verbindlich abgeben','Erledigt melden','19 Uhr','Brandschutzpass','Zwischenspeichern','Monat einreichen','Push aktivieren','Testbenachrichtigung senden']:assert word in text,word
assert DATA['url'] in reader.pages[0].extract_text()
assert '\ufffd' not in text
print(json.dumps({'file':str(OUT),'pages':len(reader.pages),'bytes':OUT.stat().st_size,'chapter_heights':measure},ensure_ascii=False))
