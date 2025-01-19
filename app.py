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
from diffusers import StableDiffusionPipeline
import PyPDF2
from io import BytesIO
import matplotlib.pyplot as plt
import seaborn as sns

# Download required NLTK data
try:
    nltk.data.find('tokenizers/punkt')
except LookupError:
    nltk.download('punkt')
try:
    nltk.data.find('averaged_perceptron_tagger')
except LookupError:
    nltk.download('averaged_perceptron_tagger')

# Load environment variables
load_dotenv()
PIXABAY_API_KEY = os.getenv('PIXABAY_API_KEY')

def initialize_session_state():
    if 'current_page' not in st.session_state:
        st.session_state.current_page = 'main'
    if 'book_content' not in st.session_state:
        st.session_state.book_content = {}

def get_pixabay_image(api_key, query):
    url = f"https://pixabay.com/api/?key={api_key}&q={query}&image_type=photo"
    response = requests.get(url)
    if response.status_code == 200:
        data = response.json()
        if data['hits']:
            return data['hits'][0]['largeImageURL']
    return None

class BookGenerator:
    def __init__(self):
        # Initialize stable, public models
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
        
        self.style_classifier = pipeline(
            "text-classification",
            model="distilbert-base-uncased",
            device=0 if torch.cuda.is_available() else -1
        )
        
        # Load spaCy for text processing
        try:
            self.nlp = spacy.load("en_core_web_sm")
        except OSError:
            os.system("python -m spacy download en_core_web_sm")
            self.nlp = spacy.load("en_core_web_sm")
            
        # Initialize quality metrics
        self.initialize_quality_metrics()

    def initialize_quality_metrics(self):
        """Initialize text quality measurement tools"""
        self.quality_metrics = {
            'readability_scores': defaultdict(float),
            'coherence_scores': defaultdict(float),
            'style_consistency': defaultdict(float)
        }

    def generate_chapter_content(self, chapter_info: Dict) -> str:
        """Generate chapter content with improved structure and quality"""
        chapter_title = chapter_info['title']
        style = chapter_info['style']
        word_count = chapter_info['word_count']
        
        # Generate content in manageable chunks
        content_parts = []
        remaining_words = word_count
        
        while remaining_words > 0:
            chunk_size = min(remaining_words, 500)
            prompt = self._create_chunk_prompt(chapter_title, style, content_parts)
            
            new_content = self.text_generator(
                prompt,
                max_length=chunk_size,
                num_return_sequences=1,
                temperature=0.8,
                top_p=0.9
            )[0]['generated_text']
            
            # Clean and process the generated content
            processed_chunk = self._process_content(new_content)
            content_parts.append(processed_chunk)
            
            remaining_words -= len(processed_chunk.split())
        
        # Combine content with smooth transitions
        final_content = self._combine_content_parts(content_parts)
        
        # Enhance content quality
        enhanced_content = self._enhance_content(final_content)
        
        return enhanced_content

    def _process_content(self, content: str) -> str:
        """Clean and improve generated content"""
        # Basic cleaning
        content = re.sub(r'\s+', ' ', content).strip()
        
        # Process with spaCy for better sentence structure
        doc = self.nlp(content)
        sentences = [sent.text.strip() for sent in doc.sents]
        
        # Improve sentence flow
        processed_sentences = []
        for i, sent in enumerate(sentences):
            if i > 0:
                # Add transition words when appropriate
                if not any(sent.lower().startswith(trans) for trans in ['however', 'moreover', 'furthermore']):
                    processed_sentences.append(sent)
                else:
                    processed_sentences.append(f"Additionally, {sent}")
            else:
                processed_sentences.append(sent)
        
        return ' '.join(processed_sentences)

    def _enhance_content(self, content: str) -> str:
        """Enhance content quality with various improvements"""
        # Improve readability
        doc = self.nlp(content)
        enhanced_sentences = []
        
        for sent in doc.sents:
            # Simplify complex sentences
            if len(list(sent)) > 30:  # Long sentence
                simplified = self._simplify_sentence(sent.text)
                enhanced_sentences.append(simplified)
            else:
                enhanced_sentences.append(sent.text)
        
        # Add section headings for better structure
        enhanced_content = self._add_section_headings('\n'.join(enhanced_sentences))
        
        return enhanced_content

    def _add_section_headings(self, content: str) -> str:
        """Add appropriate section headings to content"""
        paragraphs = content.split('\n\n')
        structured_content = []
        
        for i, para in enumerate(paragraphs):
            if i % 3 == 0:  # Add heading every few paragraphs
                # Generate relevant heading based on paragraph content
                summary = self.summarizer(para, max_length=10, min_length=5)[0]['summary_text']
                heading = f"\n## {summary.title()}\n"
                structured_content.append(heading)
            structured_content.append(para)
        
        return '\n\n'.join(structured_content)

    def generate_book_structure(self, settings: Dict) -> Dict:
        """Generate complete book structure with metadata"""
        book = {
            'title': settings['title'],
            'metadata': self._generate_metadata(settings),
            'chapters': [],
            'appendices': {
                'glossary': self._generate_glossary(),
                'index': self._generate_index(),
                'bibliography': self._generate_bibliography()
            }
        }
        
        return book

    def _generate_metadata(self, settings: Dict) -> Dict:
        """Generate book metadata"""
        return {
            'genre': settings['genre'],
            'style': settings['template'],
            'word_count': settings['total_words'],
            'chapter_count': settings['num_chapters'],
            'creation_date': datetime.now().isoformat(),
            'language': 'en',
            'version': '1.0'
        }

class EnhancedPDF(FPDF):
    def __init__(self, book_settings: Dict):
        super().__init__()
        self.book_settings = book_settings
        self.set_margins(25, 25, 25)
        self.initialize_styling()
        
    def initialize_styling(self):
        """Initialize PDF styling based on book type"""
        style_settings = {
            "48 Laws of Power Style": {
                "title_font": ("Times", 24, "B"),
                "chapter_font": ("Times", 18, "B"),
                "body_font": ("Times", 12, ""),
                "margin": 25,
                "line_height": 1.5
            },
            # Add more style presets...
        }
        
        self.style = style_settings.get(
            self.book_settings['template'],
            style_settings["48 Laws of Power Style"]
        )

    def add_chapter(self, title: str, content: str):
        """Add a chapter with proper formatting"""
        self.add_page()
        self.set_font(*self.style["title_font"])
        self.cell(0, 20, title, ln=True, align='C')
        self.ln(20)
        
        self.set_font(*self.style["body_font"])
        self.multi_cell(0, self.style["line_height"] * 10, content)

    def add_table_of_contents(self, chapters: List[Dict]):
        """Generate table of contents"""
        self.add_page()
        self.set_font(*self.style["title_font"])
        self.cell(0, 20, "Table of Contents", ln=True, align='C')
        self.ln(20)
        
        for chapter in chapters:
            self.set_font(*self.style["body_font"])
            self.cell(0, 10, f"{chapter['title']}....{chapter['page']}", ln=True)

def main():
    st.set_page_config(page_title="AI Book Generator", layout="wide")
    
    # Initialize book generator
    if 'book_generator' not in st.session_state:
        st.session_state.book_generator = BookGenerator()
    
    # Enhanced book templates
    book_templates = {
        "48 Laws of Power Style": {
            "min": 80000, "max": 100000, "chapters": 48,
            "structure": "law-based",
            "example_chapters": ["The Law of Power", "The Art of Deception", "Strategic Patience"]
        },
        "The Prince Style": {
            "min": 40000, "max": 50000, "chapters": 26,
            "structure": "advisory",
            "example_chapters": ["On Leadership", "On Strategy", "On Alliances"]
        },
        "Modern Business Book": {
            "min": 50000, "max": 70000, "chapters": 12,
            "structure": "practical",
            "example_chapters": ["Market Analysis", "Growth Strategies", "Innovation Principles"]
        },
        "Self-Help Book": {
            "min": 40000, "max": 60000, "chapters": 10,
            "structure": "progressive",
            "example_chapters": ["Understanding Yourself", "Building Habits", "Achieving Goals"]
        },
        "Novel": {
            "min": 70000, "max": 100000, "chapters": 20,
            "structure": "narrative",
            "example_chapters": ["The Beginning", "Rising Action", "Climax"]
        }
    }
    
    if st.session_state.current_page == 'main':
        st.header("Welcome to AI Book Generator")
        st.write("Create professional books and novels with AI assistance")
        
        template = st.selectbox("Choose your book template:", list(book_templates.keys()))
        if template:
            st.write(f"Typical word count: {book_templates[template]['min']} - {book_templates[template]['max']}")
            st.write(f"Recommended chapters: {book_templates[template]['chapters']}")
    
    if st.session_state.current_page == 'book settings':
        st.header("Advanced Book Settings")
        
        col1, col2 = st.columns(2)
        
        with col1:
            title = st.text_input("Book Title")
            genre = st.selectbox("Genre", [
                "Business", "Self-Help", "Philosophy", "Fiction", "Non-Fiction",
                "Historical", "Scientific", "Political", "Educational", "Biographical"
            ])
            template = st.selectbox("Writing Style Template", list(book_templates.keys()))
            
        with col2:
            word_count = st.slider("Total Words", 
                                 min_value=20000,
                                 max_value=150000,
                                 value=50000,
                                 step=1000)
            
            num_chapters = st.number_input("Number of Chapters",
                                         min_value=5,
                                         max_value=50,
                                         value=book_templates[template]["chapters"])
        
        # Custom chapter titles
        st.subheader("Custom Chapter Titles")
        chapter_titles = []
        cols = st.columns(3)
        for i in range(num_chapters):
            col_idx = i % 3
            with cols[col_idx]:
                default_title = f"Chapter {i+1}: {book_templates[template]['example_chapters'][i % len(book_templates[template]['example_chapters'])]}"
                chapter_titles.append(st.text_input(f"Chapter {i+1}", value=default_title))
        
        st.session_state.book_content = {
            'title': title,
            'genre': genre,
            'template': template,
            'total_words': word_count,
            'num_chapters': num_chapters,
            'chapter_titles': chapter_titles
        }
    
    elif st.session_state.current_page == 'generate':
        if not st.session_state.book_content:
            st.warning("Please configure your book settings first!")
            return
            
        st.header("Generate Your Book")
        st.write("Current Settings:")
        st.write(st.session_state.book_content)
        
        if st.button("Generate Book"):
            with st.spinner("Generating your book..."):
                content = generate_book_content(st.session_state.book_content)
                st.session_state.book_content['generated_content'] = content
                st.success("Book generated successfully!")
    
    elif st.session_state.current_page == 'download':
        if 'generated_content' not in st.session_state.book_content:
            st.warning("Please generate your book content first!")
            return
            
        st.header("Download Your Book")
        
        if st.button("Generate PDF"):
            with st.spinner("Creating PDF..."):
                output_path = "generated_book.pdf"
                create_pdf(st.session_state.book_content['generated_content'], output_path)
                
                with open(output_path, "rb") as pdf_file:
                    st.download_button(
                        label="Download PDF",
                        data=pdf_file,
                        file_name="generated_book.pdf",
                        mime="application/pdf"
                    )

if __name__ == "__main__":
    main()