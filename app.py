# app.py
import streamlit as st
import requests
import json
from datetime import datetime
from fpdf import FPDF
import os
from dotenv import load_dotenv
from transformers import pipeline
import torch
import spacy
import nltk
from PIL import Image
import textwrap
import re
from typing import List, Dict
import numpy as np
from collections import defaultdict
from io import BytesIO
import matplotlib.pyplot as plt
import seaborn as sns

# Initialize NLTK and spaCy
nltk.download('punkt')
nltk.download('averaged_perceptron_tagger')

# Load environment variables
load_dotenv()
PIXABAY_API_KEY = os.getenv('PIXABAY_API_KEY')

class BookGenerator:
    def __init__(self):
        self.initialize_models()
        self.initialize_quality_metrics()
        
    def initialize_models(self):
        """Initialize NLP models with error handling"""
        try:
            self.text_generator = pipeline(
                "text-generation",
                model="gpt2-medium",
                device=0 if torch.cuda.is_available() else -1
            )
            self.summarizer = pipeline(
                "summarization",
                model="facebook/bart-large-cnn",
                device=0 if torch.cuda.is_available() else -1
            )
            self.nlp = spacy.load("en_core_web_sm")
        except Exception as e:
            st.error(f"Error initializing models: {str(e)}")
            self.text_generator = None
            self.summarizer = None
            self.nlp = None

    def initialize_quality_metrics(self):
        """Initialize text quality metrics"""
        self.metrics = {
            'readability': defaultdict(float),
            'coherence': defaultdict(float),
            'style_match': defaultdict(float)
        }

    def generate_chapter_content(self, chapter_info: Dict) -> str:
        """Generate chapter content with improved quality"""
        try:
            prompt = self._create_chapter_prompt(chapter_info)
            content = self._generate_raw_content(prompt, chapter_info['word_count'])
            enhanced_content = self._enhance_content(content)
            return enhanced_content
        except Exception as e:
            st.error(f"Error generating chapter: {str(e)}")
            return f"Error generating chapter {chapter_info['title']}"

    def _create_chapter_prompt(self, chapter_info: Dict) -> str:
        """Create detailed writing prompt based on style and context"""
        style_prompts = {
            "48 Laws of Power Style": "Write an authoritative chapter about power dynamics and strategy",
            "The Prince Style": "Write a pragmatic chapter about leadership and governance",
            "Modern Business Book": "Write an insightful chapter about business strategy and success",
            "Self-Help Book": "Write an empowering chapter about personal development",
            "Novel": "Write an engaging narrative chapter with vivid descriptions"
        }
        return f"{style_prompts.get(chapter_info['style'], 'Write a chapter')} titled '{chapter_info['title']}'"

    def _generate_raw_content(self, prompt: str, word_count: int) -> str:
        """Generate initial content in chunks"""
        if not self.text_generator:
            return f"Sample content for {prompt}"
            
        content_parts = []
        remaining_words = min(word_count, 2000)  # Limit for stability
        
        while remaining_words > 0:
            chunk_size = min(remaining_words, 500)
            generated = self.text_generator(
                prompt,
                max_length=chunk_size,
                num_return_sequences=1,
                temperature=0.8
            )[0]['generated_text']
            content_parts.append(generated)
            remaining_words -= len(generated.split())
            
        return ' '.join(content_parts)

    def _enhance_content(self, content: str) -> str:
        """Enhance content quality and structure"""
        if not self.nlp:
            return content
            
        # Clean text
        content = re.sub(r'\s+', ' ', content).strip()
        
        # Process with spaCy
        doc = self.nlp(content)
        sentences = [sent.text.strip() for sent in doc.sents]
        
        # Add structure
        structured_content = []
        current_section = []
        
        for i, sentence in enumerate(sentences):
            current_section.append(sentence)
            
            if (i + 1) % 5 == 0:
                section_text = ' '.join(current_section)
                if self.summarizer:
                    heading = self.summarizer(section_text, max_length=10, min_length=5)[0]['summary_text']
                    structured_content.append(f"\n## {heading.title()}\n")
                structured_content.append(section_text)
                current_section = []
        
        if current_section:
            structured_content.append(' '.join(current_section))
            
        return '\n'.join(structured_content)

class BookFormatter:
    def __init__(self):
        self.initialize_styles()
        
    def initialize_styles(self):
        """Initialize PDF styling templates"""
        self.styles = {
            "48 Laws of Power Style": {
                "title_font": ("Times", 24, "B"),
                "chapter_font": ("Times", 18, "B"),
                "body_font": ("Times", 12, ""),
                "margins": 25,
                "line_height": 1.5
            },
            "The Prince Style": {
                "title_font": ("Helvetica", 24, "B"),
                "chapter_font": ("Helvetica", 18, "B"),
                "body_font": ("Helvetica", 12, ""),
                "margins": 30,
                "line_height": 1.6
            },
            # Add more styles as needed
        }

    def create_pdf(self, book_content: Dict) -> BytesIO:
        """Create formatted PDF"""
        try:
            pdf = FPDF()
            style = self.styles.get(book_content.get('style', "48 Laws of Power Style"))
            
            # Set basic formatting
            pdf.set_margins(style["margins"], style["margins"], style["margins"])
            
            # Add title page
            pdf.add_page()
            pdf.set_font(*style["title_font"])
            pdf.cell(0, 60, book_content['title'], ln=True, align='C')
            
            # Add chapters
            for chapter in book_content['chapters']:
                pdf.add_page()
                pdf.set_font(*style["chapter_font"])
                pdf.cell(0, 20, chapter['title'], ln=True)
                pdf.set_font(*style["body_font"])
                pdf.multi_cell(0, style["line_height"] * 10, chapter['content'])
            
            # Return PDF as BytesIO
            pdf_output = BytesIO()
            pdf.output(pdf_output)
            pdf_output.seek(0)
            return pdf_output
            
        except Exception as e:
            st.error(f"Error creating PDF: {str(e)}")
            return None

def main():
    st.set_page_config(page_title="AI Book Generator", layout="wide")
    
    # Initialize session state
    if 'book_generator' not in st.session_state:
        st.session_state.book_generator = BookGenerator()
    if 'formatter' not in st.session_state:
        st.session_state.formatter = BookFormatter()
    if 'current_step' not in st.session_state:
        st.session_state.current_step = 'settings'
    if 'book_settings' not in st.session_state:
        st.session_state.book_settings = {}
    if 'generated_book' not in st.session_state:
        st.session_state.generated_book = None

    # Book templates
    book_templates = {
        "48 Laws of Power Style": {
            "min_words": 80000,
            "max_words": 100000,
            "default_chapters": 48,
            "example_titles": ["Law 1: Never Outshine the Master", "Law 2: Never Put Too Much Trust in Friends"]
        },
        "The Prince Style": {
            "min_words": 40000,
            "max_words": 50000,
            "default_chapters": 26,
            "example_titles": ["On New Principalities", "On Military Affairs"]
        },
        "Modern Business Book": {
            "min_words": 50000,
            "max_words": 70000,
            "default_chapters": 12,
            "example_titles": ["The Art of Strategy", "Building Success"]
        },
        "Self-Help Book": {
            "min_words": 40000,
            "max_words": 60000,
            "default_chapters": 10,
            "example_titles": ["Understanding Your Potential", "Taking Action"]
        },
        "Novel": {
            "min_words": 70000,
            "max_words": 100000,
            "default_chapters": 20,
            "example_titles": ["The Beginning", "Rising Action"]
        }
    }

    # Sidebar navigation
    with st.sidebar:
        st.title("Navigation")
        step = st.radio(
            "Steps",
            ["Book Settings", "Generate Content", "Preview & Download"],
            key="navigation"
        )
        st.session_state.current_step = step.lower().replace(" & ", "_")

    # Main content area
    if st.session_state.current_step == 'book_settings':
        show_book_settings(book_templates)
    elif st.session_state.current_step == 'generate_content':
        generate_book_content()
    elif st.session_state.current_step == 'preview_download':
        preview_and_download()

def show_book_settings(templates):
    st.title("Book Settings")
    
    col1, col2 = st.columns(2)
    
    with col1:
        title = st.text_input("Book Title", key="book_title")
        template = st.selectbox("Writing Style", list(templates.keys()))
        genre = st.selectbox("Genre", [
            "Business", "Self-Help", "Philosophy", "Fiction", "Non-Fiction",
            "Historical", "Scientific", "Political", "Educational"
        ])

    with col2:
        num_chapters = st.number_input(
            "Number of Chapters",
            min_value=1,
            max_value=50,
            value=templates[template]["default_chapters"]
        )
        words_per_chapter = st.number_input(
            "Words per Chapter",
            min_value=100,
            max_value=5000,
            value=1000
        )

    # Chapter titles
    st.subheader("Chapter Titles")
    chapter_titles = []
    cols = st.columns(3)
    for i in range(num_chapters):
        with cols[i % 3]:
            default_title = templates[template]["example_titles"][i % len(templates[template]["example_titles"])]
            chapter_titles.append(st.text_input(f"Chapter {i+1}", value=default_title))

    if st.button("Save Settings"):
        st.session_state.book_settings = {
            "title": title,
            "template": template,
            "genre": genre,
            "num_chapters": num_chapters,
            "words_per_chapter": words_per_chapter,
            "chapter_titles": chapter_titles
        }
        st.success("Settings saved! Proceed to Generate Content.")

def generate_book_content():
    if not st.session_state.book_settings:
        st.warning("Please configure book settings first!")
        return
    
    st.title("Generate Content")
    st.write("Current Settings:", st.session_state.book_settings)
    
    if st.button("Generate Book"):
        with st.spinner("Generating book content..."):
            progress_bar = st.progress(0)
            chapters = []
            
            for i, title in enumerate(st.session_state.book_settings["chapter_titles"]):
                chapter_info = {
                    "title": title,
                    "style": st.session_state.book_settings["template"],
                    "word_count": st.session_state.book_settings["words_per_chapter"]
                }
                content = st.session_state.book_generator.generate_chapter_content(chapter_info)
                chapters.append({"title": title, "content": content})
                progress_bar.progress((i + 1) / len(st.session_state.book_settings["chapter_titles"]))
            
            st.session_state.generated_book = {
                "title": st.session_state.book_settings["title"],
                "style": st.session_state.book_settings["template"],
                "chapters": chapters
            }
            st.success("Book generated! Proceed to Preview & Download.")

def preview_and_download():
    if not st.session_state.generated_book:
        st.warning("Please generate book content first!")
        return
    
    st.title("Preview & Download")
    
    # Preview
    st.subheader("Preview")
    chapter_select = st.selectbox(
        "Select chapter to preview",
        [chapter["title"] for chapter in st.session_state.generated_book["chapters"]]
    )
    
    selected_chapter = next(
        chapter for chapter in st.session_state.generated_book["chapters"]
        if chapter["title"] == chapter_select
    )
    st.markdown(selected_chapter["content"])
    
    # Download options
    if st.button("Generate PDF"):
        with st.spinner("Creating PDF..."):
            pdf_output = st.session_state.formatter.create_pdf(st.session_state.generated_book)
            if pdf_output:
                st.download_button(
                    label="Download Book",
                    data=pdf_output,
                    file_name=f"{st.session_state.generated_book['title']}.pdf",
                    mime="application/pdf"
                )

if __name__ == "__main__":
    main()