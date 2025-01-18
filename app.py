import streamlit as st
import torch
from transformers import pipeline
from fpdf import FPDF
import nltk
from dataclasses import dataclass
from typing import Dict, List, Optional, Any
from textblob import TextBlob
import numpy as np
from datetime import datetime
import uuid
import logging
import os

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Download NLTK data
nltk.download('punkt')
nltk.download('averaged_perceptron_tagger')
nltk.download('wordnet')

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
        self.id = str(uuid.uuid4())
        if self.tone is None:
            self.tone = []

class ContentAnalyzer:
    def analyze_text(self, text: str) -> Dict:
        try:
            analysis = {
                'readability': self._analyze_readability(text),
                'sentiment': self._analyze_sentiment(text),
                'statistics': self._extract_statistics(text)
            }
            return analysis
        except Exception as e:
            logger.error(f"Analysis error: {e}")
            return {}

    def _analyze_readability(self, text: str) -> float:
        words = len(text.split())
        sentences = len(nltk.sent_tokenize(text))
        return 206.835 - 1.015 * (words/max(sentences, 1))

    def _analyze_sentiment(self, text: str) -> Dict:
        blob = TextBlob(text)
        return {
            'polarity': round(blob.sentiment.polarity, 2),
            'subjectivity': round(blob.sentiment.subjectivity, 2)
        }

    def _extract_statistics(self, text: str) -> Dict:
        words = text.split()
        return {
            'word_count': len(words),
            'sentence_count': len(nltk.sent_tokenize(text)),
            'average_word_length': round(sum(len(word) for word in words) / len(words) if words else 0, 2)
        }

class BookGenerator:
    def __init__(self):
        self.analyzer = ContentAnalyzer()
        self.generator = pipeline('text-generation', model='gpt2')

    def generate_book(self, metadata: BookMetadata) -> Dict[str, Any]:
        try:
            # Generate chapter titles
            chapter_titles = self._generate_chapter_titles(metadata)
            
            # Generate chapters
            chapters = []
            for title in chapter_titles:
                content = self._generate_chapter(title, metadata)
                analysis = self.analyzer.analyze_text(content)
                chapters.append({
                    'title': title,
                    'content': content,
                    'analysis': analysis
                })
            
            return {
                'metadata': metadata,
                'chapters': chapters
            }
        except Exception as e:
            logger.error(f"Book generation error: {e}")
            return {}

    def _generate_chapter_titles(self, metadata: BookMetadata) -> List[str]:
        prompt = f"Chapter titles for {metadata.genre} book '{metadata.title}':"
        response = self.generator(prompt, max_length=100, num_return_sequences=1)[0]['generated_text']
        titles = [t.strip() for t in response.split('\n') if t.strip()]
        return titles[:3]  # Limit to 3 chapters for testing

    def _generate_chapter(self, title: str, metadata: BookMetadata) -> str:
        prompt = f"Chapter: {title}\nStyle: {metadata.writing_style}\n\n"
        response = self.generator(prompt, max_length=500, num_return_sequences=1)[0]['generated_text']
        return response

def create_pdf(book_data: Dict[str, Any]) -> str:
    pdf = FPDF()
    pdf.add_page()
    
    # Add title
    pdf.set_font("Arial", "B", 24)
    pdf.cell(0, 10, book_data['metadata'].title, ln=True, align="C")
    
    # Add author
    pdf.set_font("Arial", "I", 16)
    pdf.cell(0, 10, f"By {book_data['metadata'].author}", ln=True, align="C")
    
    # Add chapters
    for chapter in book_data['chapters']:
        pdf.add_page()
        pdf.set_font("Arial", "B", 16)
        pdf.cell(0, 10, chapter['title'], ln=True)
        pdf.set_font("Arial", "", 12)
        pdf.multi_cell(0, 10, chapter['content'])
    
    filename = f"book_{datetime.now().strftime('%Y%m%d_%H%M%S')}.pdf"
    pdf.output(filename)
    return filename

def main():
    st.set_page_config(page_title="AI Book Generator", layout="wide")
    st.title("AI Book Generator")
    
    with st.form("book_setup"):
        col1, col2 = st.columns(2)
        
        with col1:
            title = st.text_input("Book Title")
            author = st.text_input("Author Name")
            genre = st.selectbox("Genre", [
                "Fiction", "Non-Fiction", "Technical", "Academic",
                "Science", "History", "Biography"
            ])
        
        with col2:
            writing_style = st.selectbox("Writing Style", [
                "Formal", "Casual", "Technical", "Academic",
                "Narrative", "Descriptive"
            ])
            target_audience = st.selectbox("Target Audience", [
                "General", "Professional", "Academic",
                "Beginners", "Advanced"
            ])
            complexity = st.slider("Complexity", 1, 5, 3)
        
        submit = st.form_submit_button("Generate Book")
        
        if submit:
            if not title or not author:
                st.error("Please fill in all required fields")
                return
            
            try:
                with st.spinner("Generating your book..."):
                    metadata = BookMetadata(
                        title=title,
                        author=author,
                        genre=genre,
                        writing_style=writing_style,
                        target_audience=target_audience,
                        complexity=complexity
                    )
                    
                    generator = BookGenerator()
                    book_data = generator.generate_book(metadata)
                    
                    if book_data and book_data['chapters']:
                        st.success("Book generated successfully!")
                        
                        tabs = st.tabs(["Preview", "Analysis", "Download"])
                        
                        with tabs[0]:
                            st.subheader("Book Preview")
                            for chapter in book_data['chapters']:
                                st.markdown(f"### {chapter['title']}")
                                st.write(chapter['content'])
                                st.markdown("---")
                        
                        with tabs[1]:
                            st.subheader("Content Analysis")
                            for i, chapter in enumerate(book_data['chapters']):
                                st.markdown(f"### Chapter {i+1} Analysis")
                                st.json(chapter['analysis'])
                        
                        with tabs[2]:
                            pdf_file = create_pdf(book_data)
                            with open(pdf_file, "rb") as f:
                                st.download_button(
                                    "Download PDF",
                                    f,
                                    file_name=pdf_file,
                                    mime="application/pdf"
                                )
                    else:
                        st.error("Failed to generate book content. Please try again.")
            
            except Exception as e:
                st.error(f"An error occurred: {str(e)}")
                logger.error(f"Generation error: {e}")

if __name__ == "__main__":
    main()