"""Build the two-page practice PDF with ReportLab. Not required for the XPI."""
from pathlib import Path
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.colors import HexColor
from reportlab.pdfbase.pdfmetrics import stringWidth

path = Path(__file__).resolve().parents[1] / "docs" / "try-citepeek.pdf"
pdf = Canvas(str(path), pagesize=(612, 792), invariant=True)
pdf.setTitle("A short reading exercise with CitePeek")
pdf.setAuthor("CitePeek")

ink = "#192331"
muted = "#526373"
blue = "#1749bb"
line = "#c8d1de"


def text(x, y, value, face="Times-Roman", size=14, color=ink):
    pdf.setFont(face, size)
    pdf.setFillColor(HexColor(color))
    pdf.drawString(x, y, value)
    width = stringWidth(value, face, size)
    assert x + width < 560, (value, width)
    return x + width


def rule(y):
    pdf.setStrokeColor(HexColor(line))
    pdf.setLineWidth(0.65)
    pdf.line(62, y, 550, y)


def page(n):
    text(62, 738, "CITEPEEK", "Helvetica-Bold", 10, blue)
    text(125, 738, "/    READING EXERCISE", "Helvetica", 10, muted)
    text(520, 738, f"{n}  /  2", "Helvetica", 10, muted)
    rule(722)
    rule(68)
    text(62, 46, "CitePeek for Zotero", "Helvetica", 10, muted)
    text(424, 46, "Practice document", "Helvetica", 10, muted)


def section(y, label, key):
    pdf.bookmarkPage(key, fit="FitH", top=y+26)
    pdf.addOutlineEntry(label, key)
    text(62, y, label, "Times-Bold", 20)


def paragraph(y, body):
    x = 62
    for word in body.split():
        target = {"[1]": "cite.1", "[2]": "cite.2", "Figure_1": "figure.1"}.get(word)
        word = word.replace("_", " ")
        if x + stringWidth(word, "Times-Roman", 14) > 548:
            y -= 20
            x = 62
        end = text(x, y, word, color=blue if target else ink)
        if target:
            pdf.linkRect("", target, (x, y - 3, end, y + 12), relative=0, thickness=0)
        x = end + 3.5
    return y


page(1)
text(62, 665, "Following a citation", "Times-Bold", 34)
text(62, 634, "Open this PDF in Zotero and click the blue [1] below.", "Helvetica", 14, muted)
section(576, "1. Start with one paper", "first")
paragraph(544, "Vaswani and colleagues [1] introduced the Transformer. Open their paper's preview and read the first few lines of the abstract. Choose Show more to see how the authors describe the role of attention in their model.")
paragraph(461, "Click Save, choose a collection and select Save + PDF. You can close the card with Escape and keep reading from the same spot. The PDF appears under the new entry in Zotero.")
section(362, "2. Follow a second reference", "second")
paragraph(330, "Devlin and colleagues [2] used a Transformer to build BERT. Open that reference and compare its abstract with the first paper. Choose Cite to copy a formatted reference, or Related articles to explore similar work.")
paragraph(244, "The reading path in Figure_1 shows how to move from a citation to a saved paper. Click the figure link to view the diagram, then use the reader's Back button to return.")
pdf.setFillColor(HexColor("#eff5ff"))
pdf.roundRect(62, 98, 488, 62, 6, fill=1, stroke=0)
text(78, 136, "Try the outline", "Helvetica-Bold", 12, blue)
text(78, 115, "Click the lines with a plus sign in the toolbar. Choose a sentence to jump to its source.", "Helvetica", 11)
pdf.showPage()

page(2)
section(660, "3. From reference to collection", "flow")
paragraph(627, "A reference identifies the cited work. The preview lets you check the title and authors before choosing a home for the item and its PDF in your Zotero library.")
pdf.bookmarkPage("figure.1", fit="FitH", top=570)
for i, title in enumerate(["Click [1]", "Read abstract", "Save + PDF"]):
    x = 62 + 177*i
    pdf.setFillColor(HexColor("#edf4ff" if i != 2 else blue))
    pdf.roundRect(x, 480, 134, 60, 7, fill=1, stroke=0)
    text(x+16, 505, title, "Helvetica-Bold", 13, blue if i != 2 else "#ffffff")
    if i != 2:
        pdf.setStrokeColor(HexColor(blue))
        pdf.setLineWidth(1.5)
        pdf.lines([(x+142,510,x+168,510), (x+162,516,x+168,510), (x+162,504,x+168,510)])
text(62, 450, "Figure 1. Reading and saving a reference from the PDF.", "Times-Italic", 14, muted)

section(375, "References", "references")
pdf.bookmarkPage("cite.1", fit="FitH", top=360)
paragraph(340, "[1] A. Vaswani, N. Shazeer, N. Parmar, J. Uszkoreit, L. Jones, A. N. Gomez, L. Kaiser and I. Polosukhin. Attention Is All You Need. arXiv:1706.03762, 2017.")
pdf.bookmarkPage("cite.2", fit="FitH", top=285)
paragraph(265, "[2] J. Devlin, M. Chang, K. Lee and K. Toutanova. BERT: Pre-training of Deep Bidirectional Transformers for Language Understanding. arXiv:1810.04805, 2018.")
rule(176)
text(62, 151, "If a click misses", "Helvetica-Bold", 12, blue)
text(62, 129, "Select a title or arXiv ID, then choose CitePeek in the selection toolbar.", "Helvetica", 11)
pdf.showPage()
pdf.save()
