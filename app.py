import streamlit as st
from transformers import pipeline, AutoModelForCausalLM, AutoTokenizer
import wikipediaapi as wikipedia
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
import arxiv
import wikipedia
from scholarly import scholarly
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
        self.arxiv_client = arxiv.Client()
        self.wikipedia = wikipedia.Wikipedia('en')
        
    def gather_research(self, topic: str, depth: int = 3) -> Dict[str, Any]:
        research_data = {}
        
        # Gather academic papers
        search = arxiv.Search(
            query=topic,
            max_results=depth,
            sort_by=arxiv.SortCriterion.Relevance
        )
        
        papers = list(search.results())
        research_data["academic"] = [
            {"title": paper.title, "summary": paper.summary}
            for paper in papers
        ]
        
        # Gather Wikipedia information
        try:
            page = self.wikipedia.page(topic)
            wiki_content = page.summary[:(depth * 500)]  # Get proportional content based on depth
            research_data["wikipedia"] = wiki_content
        except:
            logger.warning(f"Could not fetch Wikipedia content for {topic}")
            research_data["wikipedia"] = ""
            
        return research_data

class ContentGenerator:
    def __init__(self):
        # Initialize free models
        self.model_name = "facebook/opt-1.3b"  # Smaller but effective model
        self.tokenizer = AutoTokenizer.from_pretrained(self.model_name)
        self.model = AutoModelForCausalLM.from_pretrained(self.model_name)
        
        # Initialize text generation pipeline
        self.generator = pipeline(
            "text-generation",
            model=self.model,
            tokenizer=self.tokenizer,
            device="cuda" if torch.cuda.is_available() else "cpu"
        )
        
    def generate_chapter_outline(self, topic: str, research_data: Dict[str, Any]) -> List[str]:
        prompt = self._create_outline_prompt(topic, research_data)
        
        response = self.generator(
            prompt,
            max_length=500,
            num_return_sequences=1,
            temperature=0.7
        )[0]['generated_text']
        
        return self._parse_outline(response)
        
    def generate_chapter_content(self, chapter_title: str, outline: str, style: str) -> str:
        prompt = self._create_chapter_prompt(chapter_title, outline, style)
        
        response = self.generator(
            prompt,
            max_length=2000,
            num_return_sequences=1,
            temperature=0.8
        )[0]['generated_text']
        
        return response
        
    def _create_outline_prompt(self, topic: str, research_data: Dict[str, Any]) -> str:
        academic_summaries = "\n".join(
            [paper["summary"] for paper in research_data["academic"]]
        )
        wiki_content = research_data.get("wikipedia", "")
        
        return f"""Based on this research:
        
Academic papers:
{academic_summaries}

Wikipedia content:
{wiki_content}

Create a detailed chapter outline for a book about {topic}. Format as:
Chapter 1: [Title]
- Key point 1
- Key point 2

Chapter 2: [Title]
..."""
        
    def _parse_outline(self, response: str) -> List[str]:
        chapters = re.findall(r"Chapter \d+: (.+?)(?=Chapter \d+:|$)", response, re.DOTALL)
        return [chapter.strip() for chapter in chapters]

    def _create_chapter_prompt(self, chapter_title: str, outline: str, style: str) -> str:
        return f"""Write a detailed chapter titled "{chapter_title}"
Style: {style}
Outline:
{outline}

Begin chapter:"""

# Rest of the classes (BookFormatter, AmazonKDPInterface) remain the same

def main():
    st.set_page_config(page_title="Professional Book Generator", layout="wide")
    
    # Apply custom CSS
    st.markdown("""
        <style>
        .main { background-color: #f5f5f5; }
        .stButton button {
            background-color: #007bff;
            color: white;
            border-radius: 5px;
            padding: 10px 20px;
        }
        </style>
    """, unsafe_allow_html=True)
    
    st.title("Professional AI Book Generator (Free Version)")
    
    # Initialize session state
    if 'book_metadata' not in st.session_state:
        st.session_state.book_metadata = None
    
    # Main workflow
    tabs = st.tabs(["Book Setup", "Content Generation", "Export & Publish"])
    
    with tabs[0]:
        st.header("Book Setup")
        col1, col2 = st.columns(2)
        
        with col1:
            title = st.text_input("Book Title")
            author = st.text_input("Author Name")
            genre = st.selectbox("Genre", [
                "Business & Leadership",
                "Self-Help & Personal Development",
                "Psychology & Social Sciences",
                "History & Politics",
                "Philosophy & Wisdom",
                "Strategy & Power Dynamics"
            ])
            
        with col2:
            writing_style = st.selectbox("Writing Style", [
                "Academic & Research-based",
                "Narrative & Engaging",
                "Professional & Authoritative",
                "Philosophical & Thought-provoking"
            ])
            target_audience = st.selectbox("Target Audience", [
                "Business Professionals",
                "Academic Readers",
                "General Adult Audience",
                "Leaders & Executives"
            ])
            
        if st.button("Initialize Book Project"):
            st.session_state.book_metadata = BookMetadata(title, author, genre)
            st.success("Book project initialized!")
            
    with tabs[1]:
        if st.session_state.book_metadata:
            st.header("Content Generation")
            
            research_depth = st.slider("Research Depth", 1, 5, 3)
            
            if st.button("Generate Content"):
                with st.spinner("Researching and generating content..."):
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
                            writing_style
                        )
                        st.session_state.book_content[chapter] = content
                        progress_bar.progress((i + 1) / len(outline))
                        
                    st.success("Content generation complete!")
    
    # Export & Publish tab remains the same

if __name__ == "__main__":
    main()