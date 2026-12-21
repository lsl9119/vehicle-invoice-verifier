"""Check actual PDF text, never OCR or reconstruct an invoice."""
import sys, re
import pypdfium2 as pdf

def check(data,number,vin,mode):
    with pdf.PdfDocument(data) as doc:
        if len(doc)!=1 and mode=='print':
            raise ValueError('page count')
        text=''
        for page in doc:
            chars=page.get_textpage()
            text+=chars.get_text_bounded()
            chars.close()
            page.close()
        clean=re.sub(r'\s+', '',text)
        if number not in clean or vin not in clean:
            raise ValueError('missing identifiers')
        if not any(x in clean for x in ['查验时间','查验次数','查验结果','查验日期']):
            raise ValueError('not a verification result')
        if '点击图片刷新' in clean or '请输入验证码图片' in clean:
            raise ValueError('contains form')

if __name__=='__main__':
    check(sys.stdin.buffer.read(),*sys.argv[1:])
