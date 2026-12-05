//! 検索用の文字の正規化
//! 画面側（js/core/core.js の `normalize`）と同じ規則にそろえる：
//! 全角半角（NFKC）・大文字小文字・カタカナ→ひらがな を同一視する。

use unicode_normalization::UnicodeNormalization;

pub fn normalize(s: &str) -> String {
    s.nfkc()
        .flat_map(|c| c.to_lowercase())
        .map(|c| {
            if ('\u{30a1}'..='\u{30f6}').contains(&c) {
                char::from_u32(c as u32 - 0x60).unwrap_or(c)
            } else {
                c
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::normalize;

    #[test]
    fn width_case_kana() {
        assert_eq!(normalize("ＥＲＲＯＲ エラー"), "error えらー");
        assert_eq!(normalize("ｶﾀｶﾅ"), "かたかな");
    }
}
