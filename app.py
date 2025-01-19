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
        # Initialize models with error handling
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
        except Exception as e:
            st.error(f"Error initializing AI models. Using fallback mode.")
            self.text_generator = None
            self.summarizer = None

        # Initialize spaCy
        try:
            self.nlp = spacy.load("en_core_web_sm")
        except OSError:
            os.system("python -m spacy download en_core_web_sm")
            self.nlp = spacy.load("en_core_web_sm")

    def generate_chapter_content(self, chapter_info: Dict) -> str:
        """Generate chapter content with improved structure"""
        try:
            chapter_title = chapter_info['title']
            style = chapter_info['style']
            word_count = min(chapter_info['word_count'], 1000)  # Limit for stability
            
            # Create prompt based on style and title
            prompt = self._create_writing_prompt(chapter_title, style)
            
            # Generate initial content
            if self.text_generator:
                content = self.text_generator(
                    prompt,
                    max_length=word_count,
                    num_return_sequences=1,
                    temperature=0.8
                )[0]['generated_text']
            else:
                content = f"Sample content for {chapter_title}"
            
            # Process and enhance content
            enhanced_content = self._enhance_content(content)
            
            return enhanced_content
        except Exception as e:
            st.error(f"Error generating chapter content: {str(e)}")
            return f"Unable to generate content for {chapter_title}"

    def _create_writing_prompt(self, title: str, style: str) -> str:
        """Create context-aware writing prompt"""
        style_prompts = {
            "48 Laws of Power Style": "Write an authoritative chapter about power and strategy",
            "The Prince Style": "Write a pragmatic chapter about leadership and governance",
            "Modern Business Book": "Write an insightful chapter about business strategy",
            "Self-Help Book": "Write an empowering chapter about personal development",
            "Novel": "Write an engaging narrative chapter"
        }
        
        base_prompt = f"{style_prompts.get(style, 'Write a chapter')} titled '{title}'"
        return base_prompt

    def _enhance_content(self, content: str) -> str:
        """Enhance content quality"""
        try:
            # Basic cleaning
            content = re.sub(r'\s+', ' ', content).strip()
            
            # Improve structure with spaCy
            doc = self.nlp(content)
            sentences = [sent.text.strip() for sent in doc.sents]
            
            # Add section headings
            enhanced_content = []
            current_section = []
            
            for i, sentence in enumerate(sentences):
                current_section.append(sentence)
                if (i + 1) % 5 == 0:  # New section every 5 sentences
                    section_text = ' '.join(current_section)
                    if self.summarizer:
                        heading = self.summarizer(section_text, max_length=10, min_length=5)[0]['summary_text']
                        enhanced_content.append(f"\n## {heading.title()}\n")
                    enhanced_content.append(section_text)
                    current_section = []
            
            if current_section:
                enhanced_content.append(' '.join(current_section))
            
            return '\n'.join(enhanced_content)
        except Exception as e:
            st.error(f"Error enhancing content: {str(e)}")
            return content

class BookFormatter:
    def create_pdf(self, book_content: Dict) -> BytesIO:
        """Create PDF with proper formatting"""
        try:
            pdf = FPDF()
            pdf.set_margins(25, 25, 25)
            
            # Add title page
            pdf.add_page()
            pdf.set_font("Arial", "B", 24)
            pdf.cell(0, 60, book_content['title'], ln=True, align='C')
            
            # Add chapters
            pdf.set_font("Arial", size=12)
            for chapter in book_content['chapters']:
                pdf.add_page()
                pdf.set_font("Arial", "B", 16)
                pdf.cell(0, 20, chapter['title'], ln=True)
                pdf.set_font("Arial", size=12)
                pdf.multi_cell(0, 10, chapter['content'])
            
            # Save to BytesIO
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
    
    # Sidebar navigation
    with st.sidebar:
        st.title("Navigation")
        step = st.radio(
            "Steps",
            ["Book Settings", "Generate Content", "Preview & Download"]
        )
        st.session_state.current_step = step.lower().replace(" & ", "_")
    
    # Main content area
    if st.session_state.current_step == 'book_settings':
        show_book_settings()
    elif st.session_state.current_step == 'generate_content':
        generate_book_content()
    elif st.session_state.current_step == 'preview_download':
        preview_and_download()

def show_book_settings():
    st.title("Book Settings")
    
    # Book templates (as defined in your original code)
    book_templates = {
        "48 Laws of Power Style": {"min": 80000, "max": 100000, "chapters": 48},
        "The Prince Style": {"min": 40000, "max": 50000, "chapters": 26},
        "Modern Business Book": {"min": 50000, "max": 70000, "chapters": 12},
        "Self-Help Book": {"min": 40000, "max": 60000, "chapters": 10},
        "Novel": {"min": 70000, "max": 100000, "chapters": 20}
    }
    
    col1, col2 = st.columns(2)
    
    with col1:
        title = st.text_input("Book Title", key="book_title")
        template = st.selectbox("Writing Style", list(book_templates.keys()))
        genre = st.selectbox("Genre", [
            "Business", "Self-Help", "Philosophy", "Fiction", "Non-Fiction",
            "Historical", "Scientific", "Political", "Educational"
        ])
    
    with col2:
        num_chapters = st.number_input(
            "Number of Chapters",
            min_value=1,
            max_value=50,
            value=book_templates[template]["chapters"]
        )
        words_per_chapter = st.number_input(
            "Words per Chapter",
            min_value=100,
            max_value=5000,
            value=1000
        )
    
    if st.button("Save Settings"):
        st.session_state.book_settings = {
            "title": title,
            "template": template,
            "genre": genre,
            "num_chapters": num_chapters,
            "words_per_chapter": words_per_chapter
        }
        st.success("Settings saved! Proceed to Generate Content.")

def generate_book_content():
    if 'book_settings' not in st.session_state:
        st.warning("Please configure book settings first!")
        return
    
    st.title("Generate Content")
    st.write("Current Settings:", st.session_state.book_settings)
    
    if st.button("Generate Book"):
        with st.spinner("Generating book content..."):
            chapters = []
            for i in range(st.session_state.book_settings["num_chapters"]):
                chapter_info = {
                    "title": f"Chapter {i+1}",
                    "style": st.session_state.book_settings["template"],
                    "word_count": st.session_state.book_settings["words_per_chapter"]
                }
                content = st.session_state.book_generator.generate_chapter_content(chapter_info)
                chapters.append({"title": chapter_info["title"], "content": content})
            
            st.session_state.generated_book = {
                "title": st.session_state.book_settings["title"],
                "chapters": chapters
            }
            st.success("Book generated! Proceed to Preview & Download.")

def preview_and_download():
    if 'generated_book' not in st.session_state:
        st.warning("Please generate book content first!")
        return
    
    st.title("Preview & Download")
    
    # Preview first chapter
    st.subheader("Preview (First Chapter)")
    st.write(st.session_state.generated_book["chapters"][0]["content"])
    
    # Download button
    if st.button("Generate PDF"):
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