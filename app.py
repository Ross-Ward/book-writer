import streamlit as st
from transformers import pipeline, AutoModelForCausalLM, AutoTokenizer
import torch
from fpdf import FPDF
from PIL import Image, ImageDraw, ImageFont
import numpy as np
import pandas as pd
import json
import datetime
import os
import re
import requests
import yaml
from typing import List, Dict, Any
import logging
from tqdm import tqdm
import wikipedia
from pathlib import Path

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

class BookMetadata:
    def __init__(self, title: str, author: str, genre: str, isbn: str = None):
        self.title = title
        self.author = author
        self.genre = genre
        self.isbn = isbn or self._generate_isbn()
        self.creation_date = datetime.datetime.now()
        
    def _generate_isbn(self) -> str:
        return f"978-{np.random.randint(1000000000, 9999999999)}"
        
    def to_dict(self) -> dict:
        return {
            "title": self.title,
            "author": self.author,
            "genre": self.genre,
            "isbn": self.isbn,
            "creation_date": self.creation_date.isoformat()
        }

class ResearchEngine:
    def __init__(self):
        self.wikipedia = wikipedia
        
    def gather_research(self, topic: str, depth: int = 3) -> Dict[str, Any]:
        research_data = {}
        
        try:
            wiki_content = self.wikipedia.summary(topic, sentences=depth*3)
            research_data["wikipedia"] = wiki_content
            research_data["references"] = self.wikipedia.page(topic).references
        except:
            logger.warning(f"Could not fetch Wikipedia content for {topic}")
            research_data["wikipedia"] = ""
            research_data["references"] = []
            
        return research_data

class ContentGenerator:
    def __init__(self):
        self.model_name = "gpt2"  # Using GPT-2 as it's free and readily available
        self.tokenizer = AutoTokenizer.from_pretrained(self.model_name)
        self.generator = pipeline(
            "text-generation",
            model=self.model_name,
            tokenizer=self.tokenizer,
            device="cuda" if torch.cuda.is_available() else "cpu"
        )
        
    def generate_chapter_outline(self, topic: str, research_data: Dict[str, Any]) -> List[str]:
        prompt = f"Create a book outline about {topic} with 5 chapters:\n\n"
        wiki_content = research_data.get("wikipedia", "")
        if wiki_content:
            prompt += f"Based on this research:\n{wiki_content[:500]}\n\n"
            
        response = self.generator(
            prompt,
            max_length=500,
            num_return_sequences=1,
            temperature=0.7
        )[0]['generated_text']
        
        return self._parse_outline(response)
        
    def generate_chapter_content(self, chapter_title: str, outline: str, style: str) -> str:
        prompt = f"Write a chapter titled '{chapter_title}' in {style} style.\n\n"
        
        response = self.generator(
            prompt,
            max_length=1000,
            num_return_sequences=1,
            temperature=0.8
        )[0]['generated_text']
        
        return response
        
    def _parse_outline(self, response: str) -> List[str]:
        chapters = re.findall(r"Chapter \d+:?\s*(.+?)(?=Chapter \d+|$)", response, re.DOTALL)
        return [chapter.strip() for chapter in chapters if chapter.strip()]

class BookFormatter:
    def __init__(self, metadata: BookMetadata):
        self.metadata = metadata
        self.pdf = FPDF()
        self.styles = self._load_styles()
        
    def get_pdf(self) -> bytes:
        return bytes(self.pdf.output())
        
    def format_book(self, content: Dict[str, str]) -> None:
        """Format book content into professional PDF"""
        self._add_cover_page()
        self._add_copyright_page()
        self._add_table_of_contents(content)
        self._add_chapters(content)
        self._add_bibliography()
        
    def _add_cover_page(self):
        self.pdf.add_page()
        self.pdf.set_font("Arial", "B", 24)
        self.pdf.cell(0, 60, self.metadata.title, ln=True, align="C")
        self.pdf.set_font("Arial", "", 16)
        self.pdf.cell(0, 20, f"By {self.metadata.author}", ln=True, align="C")
        
    def _add_copyright_page(self):
        self.pdf.add_page()
        self.pdf.set_font("Arial", "", 12)
        self.pdf.cell(0, 20, f"© {datetime.datetime.now().year} {self.metadata.author}", ln=True)
        self.pdf.cell(0, 10, f"ISBN: {self.metadata.isbn}", ln=True)
        
    def _add_table_of_contents(self, content: Dict[str, str]):
        self.pdf.add_page()
        self.pdf.set_font("Arial", "B", 16)
        self.pdf.cell(0, 20, "Table of Contents", ln=True)
        self.pdf.set_font("Arial", "", 12)
        for chapter in content.keys():
            self.pdf.cell(0, 10, chapter, ln=True)
            
    def _add_chapters(self, content: Dict[str, str]):
        for title, text in content.items():
            self.pdf.add_page()
            self.pdf.set_font("Arial", "B", 16)
            self.pdf.cell(0, 20, title, ln=True)
            self.pdf.set_font("Arial", "", 12)
            self.pdf.multi_cell(0, 10, text)
            
    def _add_bibliography(self):
        self.pdf.add_page()
        self.pdf.set_font("Arial", "B", 16)
        self.pdf.cell(0, 20, "Bibliography", ln=True)

def main():
    st.set_page_config(page_title="Book Generator", layout="wide")
    
    st.title("AI Book Generator")
    
    if 'book_metadata' not in st.session_state:
        st.session_state.book_metadata = None
    
    tabs = st.tabs(["Book Setup", "Content Generation", "Export"])
    
    with tabs[0]:
        st.header("Book Setup")
        title = st.text_input("Book Title")
        author = st.text_input("Author Name")
        genre = st.selectbox("Genre", [
            "Business & Leadership",
            "Self-Help",
            "History",
            "Science",
            "Philosophy"
        ])
        
        if st.button("Initialize Project"):
            st.session_state.book_metadata = BookMetadata(title, author, genre)
            st.success("Book project initialized!")
            
    with tabs[1]:
        if st.session_state.book_metadata:
            st.header("Content Generation")
            
            research_depth = st.slider("Research Depth", 1, 5, 3)
            
            if st.button("Generate Content"):
                with st.spinner("Generating content..."):
                    research_engine = ResearchEngine()
                    content_generator = ContentGenerator()
                    
                    research_data = research_engine.gather_research(
                        st.session_state.book_metadata.title,
                        research_depth
                    )
                    
                    outline = content_generator.generate_chapter_outline(
                        st.session_state.book_metadata.title,
                        research_data
                    )
                    
                    st.session_state.book_content = {}
                    
                    progress_bar = st.progress(0)
                    for i, chapter in enumerate(outline):
                        content = content_generator.generate_chapter_content(
                            chapter,
                            outline[i],
                            "professional"
                        )
                        st.session_state.book_content[chapter] = content
                        progress_bar.progress((i + 1) / len(outline))
                        
                    st.success("Content generation complete!")
    
    with tabs[2]:
        if hasattr(st.session_state, 'book_content'):
            st.header("Export")
            
            formatter = BookFormatter(st.session_state.book_metadata)
            
            if st.button("Generate PDF"):
                with st.spinner("Formatting PDF..."):
                    formatter.format_book(st.session_state.book_content)
                    pdf_data = formatter.get_pdf()
                    
                    st.download_button(
                        "Download PDF",
                        pdf_data,
                        f"{st.session_state.book_metadata.title}.pdf",
                        "application/pdf"
                    )

if __name__ == "__main__":
    main()