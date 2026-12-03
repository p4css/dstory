// rhl.js — R 語法上色（index.html 與 viz.html 共用）
(function () {
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
// ---- R 語法上色：逐字元切詞（註解、字串、數字、運算子、函式、具名引數） ----
const TIDY = new Set("ggplot aes geom_point geom_col geom_bar geom_histogram geom_boxplot geom_line geom_smooth facet_wrap read_excel read_csv read_rds read_json fromJSON write_csv list.files list_rbind bind_rows bind_cols rename rename_with mutate transmute select filter fill arrange distinct slice slice_min slice_max group_by ungroup summarise count add_count pivot_longer pivot_wider unnest unnest_longer unnest_wider separate_wider_delim separate_longer_delim unite left_join right_join inner_join full_join anti_join semi_join".split(" "));
const CONST = new Set(["TRUE", "FALSE", "NA", "NULL", "NA_character_", "NA_integer_", "NA_real_", "Inf", "NaN"]);
const RESERVED = new Set(["function", "if", "else", "for", "while", "in", "return", "library"]);
function hlR(code) {
  const out = [], n = code.length, sp = (c, t) => `<span class="${c}">${esc(t)}</span>`;
  let i = 0;
  while (i < n) {
    const ch = code[i], rest = code.slice(i);
    let m;
    if (ch === "#") { m = rest.match(/^#[^\n]*/)[0]; out.push(sp("cm", m)); }
    else if (ch === '"' || ch === "'" || ch === "`") {
      let k = i + 1;
      while (k < n && code[k] !== ch) k += code[k] === "\\" ? 2 : 1;
      m = code.slice(i, Math.min(k + 1, n)); out.push(sp(ch === "`" ? "id" : "str", m));
    }
    else if ((m = rest.match(/^(\d+\.?\d*([eE][+-]?\d+)?L?|\.\d+)/))) { m = m[0]; out.push(sp("num", m)); }
    else if ((m = rest.match(/^(\.\.\.\d*|[A-Za-z.一-鿿][\w.一-鿿]*)/))) {
      m = m[0];
      const after = code.slice(i + m.length), call = /^\s*\(/.test(after), arg = /^\s*=(?!=)/.test(after);
      out.push(RESERVED.has(m) ? sp("rk", m) : CONST.has(m) ? sp("num", m)
        : call ? sp(TIDY.has(m) ? "kw" : "fn", m) : arg ? sp("arg", m) : esc(m));
    }
    else if ((m = rest.match(/^(\|>|%>%|<-|->|<=|>=|==|!=|&&|\|\||\\\(|[-+*\/^~!&|<>=$@\\])/))) { m = m[0]; out.push(sp("op", m)); }
    else { m = ch; out.push(esc(m)); }
    i += m.length;
  }
  return out.join("");
}

window.hlR = hlR;
})();
