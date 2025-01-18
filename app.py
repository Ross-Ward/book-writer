import streamlit as st
import torch
from transformers import pipeline, AutoTokenizer, AutoModelForCausalLM
from fpdf import FPDF
import nltk
import spacy
from dataclasses import dataclass
from typing import Dict, List, Optional, Any
from textblob import TextBlob
import pandas as pd
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
import hashlib
import json
import os
from datetime import datetime
from pathlib import Path
import uuid
from collections import defaultdict
import wikipediaapi
import logging

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Download required NLTK data
nltk.download('punkt')
nltk.download('averaged_perceptron_tagger')
nltk.download('wordnet')

# Initialize spaCy with error handling
try:
    nlp = spacy.load('en_core_web_sm')
except OSError:
    logger.error("Spacy model not found. Installing now...")
    os.system('python -m spacy download en_core_web_sm')
    nlp = spacy.load('en_core_web_sm')

@dataclass
class BookMetadata:
    title: str
    author: str
    genre: str
    language: str = "en"
    target_length: str = ""
    writing_style: str = ""
    target_audience: str = ""
    tone: List[str] = None
    complexity: int = 3
    version: str = "1.0"
    created_at: str = datetime.now().isoformat()
    references: List[str] = None
    
    def __post_init__(self):
        self.id = str(uuid.uuid4())
        if self.tone is None:
            self.tone = []
        if self.references is None:
            self.references = []

class ResearchEngine:
    def __init__(self):
        self.wiki = wikipediaapi.Wikipedia('en')
        
    def research_topic(self, topic: str) -> Dict[str, Any]:
        try:
            page = self.wiki.page(topic)
            if page.exists():
                return {
                    'title': page.title,
                    'content': page.summary,
                    'url': page.fullurl,
                    'references': list(page.references)
                }
            return {}
        except Exception as e:
            logger.error(f"Research error: {e}")
            return {}

class ContentAnalyzer:
    def __init__(self):
        self.vectorizer = TfidfVectorizer()
        
    def analyze_text(self, text: str) -> Dict:
        try:
            doc = nlp(text)
            
            analysis = {
                'readability': self._analyze_readability(text),
                'sentiment': self._analyze_sentiment(text),
                'key_phrases': self._extract_key_phrases(doc),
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
            'polarity': blob.sentiment.polarity,
            'subjectivity': blob.sentiment.subjectivity
        }

    def _extract_key_phrases(self, doc) -> List[str]:
        return [chunk.text for chunk in doc.noun_chunks]

    def _extract_statistics(self, text: str) -> Dict:
        words = text.split()
        return {
            'word_count': len(words),
            'sentence_count': len(nltk.sent_tokenize(text)),
            'average_word_length': sum(len(word) for word in words) / len(words) if words else 0
        }

class BookGenerator:
    def __init__(self):
        self.setup_model()
        self.analyzer = ContentAnalyzer()
        self.researcher = ResearchEngine()
        
    def setup_model(self):
        try:
            device = "cuda" if torch.cuda.is_available() else "cpu"
            model_name = "gpt2"  # Using standard GPT-2 for better compatibility
            self.tokenizer = AutoTokenizer.from_pretrained(model_name)
            self.model = AutoModelForCausalLM.from_pretrained(model_name).to(device)
            self.device = device
        except Exception as e:
            logger.error(f"Model setup error: {e}")
            raise

    def generate_book(self, metadata: BookMetadata) -> Dict[str, Any]:
        try:
            # Research the topic
            research = self.researcher.research_topic(metadata.title)
            
            # Generate chapter outline
            outline = self._generate_outline(metadata)
            
            # Generate chapters
            chapters = []
            for chapter_title in outline:
                chapter_content = self._generate_chapter(
                    chapter_title,
                    metadata,
                    research
                )
                chapters.append({
                    'title': chapter_title,
                    'content': chapter_content,
                    'analysis': self.analyzer.analyze_text(chapter_content)
                })
            
            return {
                'metadata': metadata,
                'outline': outline,
                'chapters': chapters,
                'references': [research] if research else []
            }
        except Exception as e:
            logger.error(f"Book generation error: {e}")
            return {}

    def _generate_outline(self, metadata: BookMetadata) -> List[str]:
        prompt = f"Create a chapter outline for a {metadata.genre} book titled '{metadata.title}' "
        prompt += f"written in a {metadata.writing_style} style for a {metadata.target_audience} audience."
        
        outline_text = self.generate_text(prompt)
        return [line.strip() for line in outline_text.split('\n') if line.strip()]

    @torch.no_grad()
    def generate_text(self, prompt: str, max_length: int = 1000) -> str:
        try:
            inputs = self.tokenizer(prompt, return_tensors="pt").to(self.device)
            outputs = self.model.generate(
                **inputs,
                max_length=max_length,
                num_return_sequences=1,
                no_repeat_ngram_size=3,
                do_sample=True,
                top_p=0.95,
                temperature=0.7
            )
            return self.tokenizer.decode(outputs[0], skip_special_tokens=True)
        except Exception as e:
            logger.error(f"Text generation error: {e}")
            return ""

    def _generate_chapter(self, chapter_title: str, metadata: BookMetadata, research: Dict) -> str:
        context = research.get('content', '')[:500] if research else ''
        
        prompt = f"""Write a chapter titled '{chapter_title}' for a {metadata.genre} book.
        Style: {metadata.writing_style}
        Audience: {metadata.target_audience}
        Complexity: {metadata.complexity}/5
        
        Context:
        {context}
        
        Chapter:
        """
        
        return self.generate_text(prompt, max_length=2000)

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
    pdf.set_font("Arial", "", 12)
    for chapter in book_data['chapters']:
        pdf.add_page()
        pdf.set_font("Arial", "B", 16)
        pdf.cell(0, 10, chapter['title'], ln=True)
        pdf.set_font("Arial", "", 12)
        pdf.multi_cell(0, 10, chapter['content'])
    
    # Add references
    if book_data['references']:
        pdf.add_page()
        pdf.set_font("Arial", "B", 16)
        pdf.cell(0, 10, "References", ln=True)
        pdf.set_font("Arial", "", 12)
        for ref in book_data['references']:
            if ref:
                pdf.multi_cell(0, 10, f"- {ref['title']}: {ref['url']}")
    
    # Save PDF
    filename = f"generated_book_{datetime.now().strftime('%Y%m%d_%H%M%S')}.pdf"
    pdf.output(filename)
    return filename

def main():
    st.set_page_config(page_title="AI Book Generator", layout="wide")
    st.title("AI Book Generator")
    
    with st.form("book_setup"):
        col1, col2, col3 = st.columns(3)
        
        with col1:
            title = st.text_input("Book Title")
            author = st.text_input("Author Name")
            genre = st.selectbox("Genre", [
                "Fiction", "Non-Fiction", "Technical", "Academic",
                "Science", "History", "Biography", "Business"
            ])
        
        with col2:
            target_length = st.select_slider("Length", ["Short", "Medium", "Long"])
            writing_style = st.selectbox("Writing Style", [
                "Formal", "Casual", "Technical", "Academic",
                "Narrative", "Descriptive", "Analytical"
            ])
            target_audience = st.selectbox("Target Audience", [
                "General", "Professional", "Academic",
                "Beginners", "Intermediate", "Advanced"
            ])
        
        with col3:
            complexity = st.slider("Content Complexity", 1, 5, 3)
            tone = st.multiselect("Tone", [
                "Informative", "Engaging", "Professional",
                "Friendly", "Authoritative", "Conversational"
            ])
        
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
                        target_length=target_length,
                        writing_style=writing_style,
                        target_audience=target_audience,
                        tone=tone,
                        complexity=complexity
                    )
                    
                    generator = BookGenerator()
                    book_data = generator.generate_book(metadata)
                    
                    if book_data:
                        # Display book preview
                        st.success("Book generated successfully!")
                        
                        # Create tabs for different views
                        preview_tab, analysis_tab, download_tab = st.tabs([
                            "Preview", "Analysis", "Download"
                        ])
                        
                        with preview_tab:
                            st.subheader("Book Preview")
                            for chapter in book_data['chapters']:
                                st.markdown(f"### {chapter['title']}")
                                st.write(chapter['content'])
                                st.markdown("---")
                        
                        with analysis_tab:
                            st.subheader("Content Analysis")
                            for i, chapter in enumerate(book_data['chapters']):
                                st.markdown(f"### Chapter {i+1} Analysis")
                                st.json(chapter['analysis'])
                        
                        with download_tab:
                            st.subheader("Download Book")
                            pdf_file = create_pdf(book_data)
                            with open(pdf_file, "rb") as f:
                                st.download_button(
                                    "Download PDF",
                                    f,
                                    file_name=pdf_file,
                                    mime="application/pdf"
                                )
                    else:
                        st.error("Failed to generate book. Please try again.")
                        
            except Exception as e:
                st.error(f"An error occurred: {str(e)}")
                logger.error(f"Generation error: {e}")

if __name__ == "__main__":
    main()