import { describe, expect, it } from 'vitest'
import { compactCode, minifyCode } from './minify'

describe('safe whitespace minification', () => {
  it('preserves CSS strings, comments and calc spacing', () => {
    const input = '.x  {\n  content: "hello  world";  width: calc(1px  +  2px); /*  keep   this */ }'
    expect(minifyCode(input, 'css')).toBe('.x { content: "hello  world"; width: calc(1px + 2px); /*  keep   this */ }')
    expect(() => minifyCode('.\\31  0 { color: red }', 'css')).toThrow(/escapes outside quoted strings/i)
    expect(() => minifyCode('a { content: "bad }', 'css')).toThrow(/not closed/i)
  })
  it('preserves SQL string values, quoted identifiers, comments and dollar-quoted text', () => {
    const input = "SELECT  'a  b', \"a  b\", $$a  b$$, [a  b] -- leave   this\n  FROM   people"
    expect(minifyCode(input, 'sql')).toBe("SELECT 'a  b', \"a  b\", $$a  b$$, [a  b] -- leave   this\nFROM people")
    expect(minifyCode("SELECT 'O''Brien  X'", 'sql')).toBe("SELECT 'O''Brien  X'")
  })
  it('reduces whitespace within tags while retaining attributes and preformatted content', () => {
    const input = '<div   title="a  b">hello  world<pre> a   b\n  c </pre><script>const s = "<div   x>";  x()</script></div>'
    expect(minifyCode(input, 'html')).toBe('<div title="a  b">hello  world<pre> a   b\n  c </pre><script>const s = "<div   x>";  x()</script></div>')
    expect(() => minifyCode('<div title="bad>', 'html')).toThrow(/not closed/i)
  })
})

describe('compact minification', () => {
  it('removes CSS comments and spaces but keeps tokens, combinators, escapes and url() intact', () => {
    const css = (source: string) => compactCode(source, 'css')
    expect(css('.card {\n  border: 2px solid red; /* note */\n  margin: 0 , 1px;\n}\n')).toBe('.card{border:2px solid red;margin:0,1px}')
    expect(css('a :hover , b > c { width: calc(1px + 2px) }')).toBe('a :hover,b > c{width:calc(1px + 2px)}')
    expect(css('.sm\\:p { x: 1 } .a\\: b{y:1}')).toBe('.sm\\:p{x:1}.a\\: b{y:1}')
    expect(css('.\\31  0 { x: 1 }')).toBe('.\\31  0{x:1}')
    expect(css('a{background:url(data:a;b,/*c*/  );content:"/* x  */"}')).toBe('a{background:url(data:a;b,/*c*/  );content:"/* x  */"}')
    expect(css('div/**/.a{--x: ;margin:1px/**/2px}')).toBe('div/**/.a{--x: ;margin:1px/**/2px}')
    expect(css('/*! license */ a{}')).toBe('/*! license */ a{}')
    expect(css('@media screen and (min-width: 1px) { a{} }')).toBe('@media screen and (min-width:1px){a{}}')
  })
  it('removes SQL comments without joining lines into them or touching literals', () => {
    const sql = (source: string) => compactCode(source, 'sql')
    expect(sql("SELECT a, -- first\n b /* x */ FROM t WHERE s = '--  no  /*'")).toBe("SELECT a,b FROM t WHERE s = '--  no  /*'")
    expect(sql('SELECT 5--3\nFROM t')).toBe('SELECT 5--3\nFROM t')
    expect(sql("SELECT d #> '{a}'  # c\n FROM t")).toBe("SELECT d #> '{a}' # c\nFROM t")
    expect(sql('SELECT /*+ INDEX(t) */ 1')).toBe('SELECT /*+ INDEX(t) */ 1')
    expect(sql('/* a /* b */ c */ SELECT 1')).toBe('SELECT 1')
    expect(sql("SELECT ARRAY['a]  b'],  x[1]")).toBe("SELECT ARRAY['a]  b'],x[1]")
    expect(() => sql("SELECT 'C:\\'  , 'a  b'")).toThrow(/backslash/i)
    expect(compactCode("SELECT 'C:\\'  , 'a  b'", 'sql', 'standard')).toBe("SELECT 'C:\\','a  b'")
    expect(compactCode("SELECT 'it\\'s  a'  ,  1", 'sql', 'backslash')).toBe("SELECT 'it\\'s  a',1")
  })
  it('collapses HTML text but keeps pre, scripts, conditional comments and word gaps', () => {
    const html = (source: string) => compactCode(source, 'html')
    expect(html('<div >\n  <b>a</b> <!-- x --> <i>b</i>\n</div>')).toBe('<div> <b>a</b> <i>b</i> </div>')
    expect(html('<pre>a\n  b <b> c  d</b></pre>  <script>a  //  x\nb</script>')).toBe('<pre>a\n  b <b> c  d</b></pre> <script>a  //  x\nb</script>')
    expect(html('<!--[if mso]> x <![endif]-->')).toBe('<!--[if mso]> x <![endif]-->')
    expect(html("<p title=it's  id=a>x  y</p>")).toBe("<p title=it's id=a>x y</p>")
  })
})
