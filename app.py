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
import wikipedia
from sentence_transformers import SentenceTransformer
import faiss
from dotenv import load_dotenv
import logging
from langchain.document_loaders import WikipediaLoader
from langchain.text_splitter import RecursiveCharacterTextSplitter
from langchain.vectorstores import FAISS
from langchain.embeddings import HuggingFaceEmbeddings

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Load environment variables
load_dotenv()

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
        self.embedder = SentenceTransformer('all-MiniLM-L6-v2')
        self.fact_checker = pipeline('text-classification', model='roberta-large-mnli')
        
    def research_topic(self, topic: str) -> Dict[str, Any]:
        try:
            # Search Wikipedia
            wiki_results = wikipedia.search(topic)
            research_data = []
            
            for title in wiki_results[:3]:
                try:
                    page = wikipedia.page(title)
                    research_data.append({
                        'title': page.title,
                        'content': page.content,
                        'url': page.url,
                        'references': page.references
                    })
                except wikipedia.exceptions.WikipediaException as e:
                    logger.error(f"Error fetching Wikipedia page: {e}")
                    continue
            
            return {
                'research_data': research_data,
                'embedding': self.embedder.encode(topic).tolist()
            }
        except Exception as e:
            logger.error(f"Research error: {e}")
            return {'research_data': [], 'embedding': None}

class ContentAnalyzer:
    def __init__(self):
        self.vectorizer = TfidfVectorizer()
        self.sentiment_analyzer = pipeline('sentiment-analysis')
        
    def analyze_text(self, text: str) -> Dict:
        try:
            doc = nlp(text)
            
            analysis = {
                'readability': self._analyze_readability(text),
                'sentiment': self._analyze_sentiment(text),
                'key_phrases': self._extract_key_phrases(doc),
                'named_entities': self._extract_entities(doc),
                'statistics': self._extract_statistics(text)
            }
            
            return analysis
        except Exception as e:
            logger.error(f"Analysis error: {e}")
            return {}

    def _analyze_readability(self, text: str) -> float:
        words = len(text.split())
        sentences = len(nltk.sent_tokenize(text))
        syllables = self._count_syllables(text)
        return 206.835 - 1.015 * (words/max(sentences, 1)) - 84.6 * (syllables/max(words, 1))

    def _count_syllables(self, text: str) -> int:
        return len([word for word in text.split() if self._count_word_syllables(word) >= 1])

    def _count_word_syllables(self, word: str) -> int:
        return len(TextBlob(word).words[0].split('-'))

    def _analyze_sentiment(self, text: str) -> Dict:
        return self.sentiment_analyzer(text[:512])[0]

    def _extract_key_phrases(self, doc) -> List[str]:
        return [chunk.text for chunk in doc.noun_chunks]

    def _extract_entities(self, doc) -> Dict[str, List[str]]:
        entities = defaultdict(list)
        for ent in doc.ents:
            entities[ent.label_].append(ent.text)
        return dict(entities)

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
            model_name = "gpt2-medium"  # Using a larger model for better quality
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
            outline = self._generate_outline(metadata, research)
            
            # Generate chapters
            chapters = []
            for chapter_title in outline:
                chapter_content = self._generate_chapter(
                    chapter_title,
                    metadata,
                    research['research_data']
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
                'references': research['research_data']
            }
        except Exception as e:
            logger.error(f"Book generation error: {e}")
            return {}

    def _generate_outline(self, metadata: BookMetadata, research: Dict) -> List[str]:
        prompt = f"Create a chapter outline for a {metadata.genre} book titled '{metadata.title}' "
        prompt += f"written in a {metadata.writing_style} style for a {metadata.target_audience} audience."
        
        return self.generate_text(prompt).split('\n')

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

    def _generate_chapter(self, chapter_title: str, metadata: BookMetadata, research_data: List[Dict]) -> str:
        # Create a context-aware prompt using research data
        context = "\n".join([data['content'][:500] for data in research_data])
        
        prompt = f"""Write a chapter titled '{chapter_title}' for a {metadata.genre} book.
        Style: {metadata.writing_style}
        Audience: {metadata.target_audience}
        Complexity: {metadata.complexity}/5
        
        Use this research context:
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
    pdf.add_page()
    pdf.set_font("Arial", "B", 16)
    pdf.cell(0, 10, "References", ln=True)
    pdf.set_font("Arial", "", 12)
    for ref in book_data['references']:
        pdf.multi_cell(0, 10, f"- {ref['title']}: {ref['url']}")
    
    # Save PDF
    filename = f"generated_book_{datetime.now().strftime('%Y%m%d_%H%M%S')}.pdf"
    pdf.output(filename)
    return filename

def main():
    st.set_page_config(page_title="Advanced AI Book Generator", layout="wide")
    st.title("Advanced AI Book Generator")
    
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