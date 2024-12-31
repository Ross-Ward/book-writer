import streamlit as st
from transformers import pipeline
import torch
from fpdf import FPDF
from typing import Dict, Any, List
import yaml
import logging
from dataclasses import dataclass

@dataclass
class BookMetadata:
    title: str
    author: str
    genre: str
    target_length: str = ""
    writing_style: str = ""
    target_audience: str = ""
    tone: List[str] = None
    complexity: int = 3

    def __post_init__(self):
        if self.tone is None:
            self.tone = []

class BookFormatter:
    def __init__(self, metadata: BookMetadata):
        self.metadata = metadata
        self.pdf = FPDF()
        self.default_styles = {
            'title': {'font': 'Arial', 'size': 24, 'style': 'B'},
            'chapter': {'font': 'Arial', 'size': 16, 'style': 'B'},
            'body': {'font': 'Arial', 'size': 12, 'style': ''}
        }

    def format_pdf(self, content: Dict[str, str]) -> bytes:
        self.pdf.add_page()
        self._add_title()
        self._add_chapters(content)
        return self.pdf.output(dest='S').encode('latin-1')

    def _add_title(self):
        style = self.default_styles['title']
        self.pdf.set_font(style['font'], style['style'], style['size'])
        self.pdf.cell(0, 20, self.metadata.title, ln=True, align='C')

    def _add_chapters(self, content: Dict[str, str]):
        style = self.default_styles['body']
        self.pdf.set_font(style['font'], style['style'], style['size'])
        for chapter, text in content.items():
            self.pdf.add_page()
            self._add_chapter_title(chapter)
            self.pdf.multi_cell(0, 10, text)

    def _add_chapter_title(self, title: str):
        style = self.default_styles['chapter']
        self.pdf.set_font(style['font'], style['style'], style['size'])
        self.pdf.cell(0, 15, title, ln=True)

class ContentGenerator:
    def __init__(self):
        self.generator = pipeline('text-generation', model='gpt2')

    def generate_chapter(self, prompt: str, max_length: int = 1000) -> str:
        return self.generator(prompt, max_length=max_length)[0]['generated_text']

def main():
    st.set_page_config(page_title="Professional Book Generator", layout="wide")
    st.title("AI Book Generator")
    
    if 'step' not in st.session_state:
        st.session_state.step = 1

    with st.form("book_setup"):
        st.header("1. Book Project Setup")
        
        col1, col2 = st.columns(2)
        with col1:
            title = st.text_input("Book Title")
            author = st.text_input("Author Name")
            topic = st.text_area("Book Topic/Description", height=100)
            
            genre = st.selectbox("Genre", [
                "Business & Leadership",
                "Self-Help & Personal Development",
                "Psychology & Social Sciences",
                "History & Politics",
                "Philosophy & Wisdom",
                "Technology & Future"
            ])
            
            target_length = st.select_slider(
                "Target Book Length",
                options=["Short (10k words)", "Medium (30k words)", "Long (50k+ words)"]
            )
            
        with col2:
            writing_style = st.selectbox("Writing Style", [
                "Academic & Research-based",
                "Narrative & Engaging",
                "Professional & Authoritative",
                "Conversational & Accessible"
            ])
            
            target_audience = st.selectbox("Target Audience", [
                "Business Professionals",
                "Academic Readers",
                "General Adult Audience",
                "Technical Experts"
            ])
            
            tone = st.multiselect("Desired Tone", [
                "Professional",
                "Friendly",
                "Authoritative",
                "Educational"
            ])
            
            complexity = st.slider("Content Complexity", 1, 5, 3)

        submitted = st.form_submit_button("Initialize Project")
        if submitted and title and author and genre:
            st.session_state.book_metadata = BookMetadata(
                title=title,
                author=author,
                genre=genre,
                target_length=target_length,
                writing_style=writing_style,
                target_audience=target_audience,
                tone=tone,
                complexity=complexity
            )
            st.session_state.step = 2
            st.success("Book project initialized!")

    if st.session_state.step >= 2:
        st.header("2. Content Generation")
        
        with st.expander("Content Settings"):
            chapter_count = st.number_input("Number of Chapters", 5, 20, 10)
            
            if st.button("Generate Content"):
                generator = ContentGenerator()
                chapters = {}
                progress = st.progress(0)
                
                for i in range(chapter_count):
                    chapter_title = f"Chapter {i+1}"
                    prompt = f"Write {chapter_title} about {topic} in {writing_style} style"
                    chapters[chapter_title] = generator.generate_chapter(prompt)
                    progress.progress((i + 1) / chapter_count)
                
                st.session_state.book_content = chapters
                st.success("Content generated successfully!")

    if hasattr(st.session_state, 'book_content'):
        st.header("3. Export Options")
        
        if st.button("Generate PDF"):
            formatter = BookFormatter(st.session_state.book_metadata)
            pdf_bytes = formatter.format_pdf(st.session_state.book_content)
            st.download_button(
                "Download PDF",
                pdf_bytes,
                f"{st.session_state.book_metadata.title}.pdf",
                "application/pdf"
            )

if __name__ == "__main__":
    main()