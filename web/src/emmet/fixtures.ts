/** An Emmet abbreviation, the fence it is typed in, and the text Tab gives under Margin's two-space indent. */
export interface EmmetFixture {
  readonly fence: "html" | "jsx" | "css";
  readonly abbreviation: string;
  readonly gives: string;
  readonly note: string;
}

/**
 * Emmet by example (M39.7). `expand.test.ts` expands every row the way Tab does, and the HTML and
 * CSS Abbreviations Cheat Sheet is built from them, so the sheet shows only what Tab gives.
 */
export const emmetFixtures: readonly EmmetFixture[] = [
  { fence: "html", abbreviation: "ul>li*3", gives: "<ul>\n  <li></li>\n  <li></li>\n  <li></li>\n</ul>", note: "A > puts the next element inside, and * repeats it." },
  { fence: "html", abbreviation: "div.card>h2+p", gives: '<div class="card">\n  <h2></h2>\n  <p></p>\n</div>', note: "A dot adds a class, and + puts the next element beside the last." },
  { fence: "html", abbreviation: "div#app", gives: '<div id="app"></div>', note: "A # sets the id." },
  { fence: "html", abbreviation: "a[href=#]", gives: '<a href="#"></a>', note: "Square brackets set attributes." },
  { fence: "html", abbreviation: "p{Hello}", gives: "<p>Hello</p>", note: "Braces hold the text." },
  { fence: "html", abbreviation: "ul>li.item$*3", gives: '<ul>\n  <li class="item1"></li>\n  <li class="item2"></li>\n  <li class="item3"></li>\n</ul>', note: "A $ numbers each copy." },
  { fence: "html", abbreviation: "header>h1^main", gives: "<header>\n  <h1></h1>\n</header>\n<main></main>", note: "A ^ climbs back out one level." },
  { fence: "html", abbreviation: "img", gives: '<img src="" alt="">', note: "A tag alone gets the attributes it needs." },
  { fence: "html", abbreviation: "input:email", gives: '<input type="email" name="" id="">', note: "A colon picks a kind of the element." },
  { fence: "html", abbreviation: "lorem5", gives: "Lorem ipsum dolor sit amet.", note: "The word lorem and a count give that many words of filler text." },
  {
    fence: "html",
    abbreviation: "!",
    gives: '<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1.0">\n  <title>Document</title>\n</head>\n<body>\n  \n</body>\n</html>',
    note: "A ! alone gives a whole page.",
  },
  { fence: "jsx", abbreviation: "<div.card", gives: '<div className="card"></div>', note: "In a jsx or tsx block, start with <, so Tab after a word of JavaScript still types a tab." },
  { fence: "css", abbreviation: "m10", gives: "margin: 10px;", note: "Letters name the property, and a number is its value in pixels." },
  { fence: "css", abbreviation: "p10-20", gives: "padding: 10px 20px;", note: "A hyphen starts the next value." },
  { fence: "css", abbreviation: "w100p", gives: "width: 100%;", note: "A p after a number means percent." },
  { fence: "css", abbreviation: "fz16", gives: "font-size: 16px;", note: "fz is font-size." },
  { fence: "css", abbreviation: "df", gives: "display: flex;", note: "Some letters name a property and its value." },
  { fence: "css", abbreviation: "jcc", gives: "justify-content: center;", note: "jc is justify-content, and c its value center." },
  { fence: "css", abbreviation: "aic", gives: "align-items: center;", note: "ai is align-items." },
  { fence: "css", abbreviation: "pos:a", gives: "position: absolute;", note: "A colon picks the value." },
  { fence: "css", abbreviation: "c#f00", gives: "color: #f00;", note: "A # starts a color." },
  { fence: "css", abbreviation: "bd1-s#ccc", gives: "border: 1px solid #ccc;", note: "Values in a row: width, style and color." },
  { fence: "css", abbreviation: "m10!", gives: "margin: 10px !important;", note: "A ! at the end adds !important." },
  { fence: "css", abbreviation: "m10+p5", gives: "margin: 10px;\npadding: 5px;", note: "A + joins properties, one to a line." },
  { fence: "css", abbreviation: "@m", gives: "@media screen {\n  \n}", note: "An @ starts a rule, such as @media." },
];
