//! Reads the provider operation names from hirsel's `host_op.rs`, so the JSON can name each op.
use std::{env, fs, path::PathBuf};

fn main() {
    let hirsel = env::var("HIRSEL_DIR").unwrap_or_else(|_| "../../hirsel".into());
    let source = PathBuf::from(hirsel).join("crates/hirsel-core-ids/src/host_op.rs");
    println!("cargo:rerun-if-changed={}", source.display());
    println!("cargo:rerun-if-env-changed=HIRSEL_DIR");
    let text = fs::read_to_string(&source).expect("read host_op.rs");
    let body = text.split("host_ops! {").nth(1).expect("host_ops! table");
    let body = &body[..body.find("\n}").expect("table end")];
    let mut rows = String::new();
    for line in body.lines() {
        let line = line.trim();
        let Some((name, rest)) = line.split_once(" = ") else { continue };
        let code = rest.trim_end_matches(',');
        if name.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_')
            && code.parse::<u8>().is_ok()
        {
            rows.push_str(&format!("    ({code}, \"{name}\"),\n"));
        }
    }
    let out = PathBuf::from(env::var("OUT_DIR").unwrap()).join("ops.rs");
    fs::write(out, format!("pub const OPS: &[(u8, &str)] = &[\n{rows}];\n")).unwrap();
}
