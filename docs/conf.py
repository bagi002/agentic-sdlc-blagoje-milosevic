"""Sphinx configuration for the Trading Card Game kata documentation."""

# -- Project information -----------------------------------------------------
project = "Trading Card Game"
copyright = "2026, Blagoje Milošević"
author = "Blagoje Milošević"
release = "1.0.0"

# -- General configuration ---------------------------------------------------
extensions = [
    "sphinx_wagtail_theme",
    "myst_parser",
    "sphinx_new_tab_link",
]

new_tab_link_show_external_link_icon = True

exclude_patterns = ["_build", "Thumbs.db", ".DS_Store"]

# -- Options for HTML output -------------------------------------------------
html_theme = "sphinx_wagtail_theme"

html_theme_options = {
    "project_name": "Trading Card Game",
    "github_url": "https://github.com/bagi002/agentic-sdlc-blagoje-milosevic/blob/main/docs/",
    "footer_links": "",
}

html_show_copyright = True
html_last_updated_fmt = "%b %d, %Y"
html_show_sphinx = False

# -- MyST Parser configuration -----------------------------------------------
myst_enable_extensions = [
    "colon_fence",
    "deflist",
    "tasklist",
]
