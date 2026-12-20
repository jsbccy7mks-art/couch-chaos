package com.couchchaos.tv;

import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * A small JSON reader (objects, arrays, strings, numbers, true/false/null) that works on any Java,
 * so the update check can be tested without Android. Objects come back as Map, arrays as List,
 * numbers as Double.
 */
final class MiniJson {
    private final String s;
    private int i;
    private int depth;

    private MiniJson(String s) {
        this.s = s;
    }

    static Object parse(String text) throws IOException {
        MiniJson p = new MiniJson(text);
        p.ws();
        Object v = p.value();
        p.ws();
        if (p.i != p.s.length()) throw p.err("unexpected text after the data");
        return v;
    }

    private IOException err(String what) {
        return new IOException("Could not read the answer from GitHub (" + what + ").");
    }

    private void ws() {
        while (i < s.length() && " \t\r\n".indexOf(s.charAt(i)) >= 0) i++;
    }

    private Object value() throws IOException {
        if (i >= s.length()) throw err("it ended early");
        char c = s.charAt(i);
        if (c == '{') return object();
        if (c == '[') return array();
        if (c == '"') return string();
        if (s.startsWith("true", i)) { i += 4; return Boolean.TRUE; }
        if (s.startsWith("false", i)) { i += 5; return Boolean.FALSE; }
        if (s.startsWith("null", i)) { i += 4; return null; }
        return number();
    }

    private Map<String, Object> object() throws IOException {
        if (++depth > 40) throw err("too deep");
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        i++; // {
        ws();
        if (i < s.length() && s.charAt(i) == '}') { i++; depth--; return m; }
        while (true) {
            ws();
            if (i >= s.length() || s.charAt(i) != '"') throw err("expected a name");
            String k = string();
            ws();
            if (i >= s.length() || s.charAt(i) != ':') throw err("expected a colon");
            i++;
            ws();
            m.put(k, value());
            ws();
            if (i >= s.length()) throw err("it ended early");
            char c = s.charAt(i++);
            if (c == '}') break;
            if (c != ',') throw err("expected a comma");
        }
        depth--;
        return m;
    }

    private List<Object> array() throws IOException {
        if (++depth > 40) throw err("too deep");
        List<Object> l = new ArrayList<Object>();
        i++; // [
        ws();
        if (i < s.length() && s.charAt(i) == ']') { i++; depth--; return l; }
        while (true) {
            ws();
            l.add(value());
            ws();
            if (i >= s.length()) throw err("it ended early");
            char c = s.charAt(i++);
            if (c == ']') break;
            if (c != ',') throw err("expected a comma");
        }
        depth--;
        return l;
    }

    private String string() throws IOException {
        StringBuilder b = new StringBuilder();
        i++; // opening quote
        while (true) {
            if (i >= s.length()) throw err("a text never ended");
            char c = s.charAt(i++);
            if (c == '"') break;
            if (c != '\\') { b.append(c); continue; }
            if (i >= s.length()) throw err("a text never ended");
            char e = s.charAt(i++);
            switch (e) {
                case '"': b.append('"'); break;
                case '\\': b.append('\\'); break;
                case '/': b.append('/'); break;
                case 'b': b.append('\b'); break;
                case 'f': b.append('\f'); break;
                case 'n': b.append('\n'); break;
                case 'r': b.append('\r'); break;
                case 't': b.append('\t'); break;
                case 'u':
                    if (i + 4 > s.length()) throw err("a bad character code");
                    try {
                        b.append((char) Integer.parseInt(s.substring(i, i + 4), 16));
                    } catch (NumberFormatException ex) {
                        throw err("a bad character code");
                    }
                    i += 4;
                    break;
                default: throw err("a bad escape");
            }
        }
        return b.toString();
    }

    private Double number() throws IOException {
        int start = i;
        while (i < s.length() && "+-0123456789.eE".indexOf(s.charAt(i)) >= 0) i++;
        if (start == i) throw err("unexpected character");
        try {
            return Double.valueOf(s.substring(start, i));
        } catch (NumberFormatException e) {
            throw err("a bad number");
        }
    }
}
