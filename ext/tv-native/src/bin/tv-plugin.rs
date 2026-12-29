//! The command line plugin runner: `cargo run --features cli --bin tv-plugin -- --help` (see tv_native::cli).

fn main() {
    // The CLI speaks English, so the host's and the plugins' texts it prints do too
    tv_i18n::set_language(tv_i18n::Language::En);
    std::process::exit(tv_native::cli::run(std::env::args().skip(1)));
}
